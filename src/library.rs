use crate::games::path_key;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeSet, VecDeque},
    env, fs,
    io::Read,
    os::windows::fs::MetadataExt,
    path::{Component, Path, PathBuf, Prefix},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
};
use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
use winreg::{
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE},
    RegKey,
};

#[derive(Serialize, Debug)]
pub struct Entry {
    platform: &'static str,
    source_id: Option<String>,
    name: String,
    paths: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Epic {
    #[serde(default)]
    app_name: String,
    display_name: String,
    install_location: PathBuf,
    launch_executable: PathBuf,
}

const PREF_KEY: &str = r"Software\SevenJL\KeyGuard";
const FOLDERS: &str = "LibraryFolders";
const ROOT_LIMIT: usize = 8;

#[tauri::command]
pub fn library_roots() -> Result<Vec<String>, String> {
    match RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(PREF_KEY)
        .and_then(|key| key.get_value::<Vec<String>, _>(FOLDERS))
    {
        Ok(paths) => Ok(paths
            .into_iter()
            .filter(|s| !s.is_empty())
            .take(ROOT_LIMIT)
            .collect()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(_) => Err("libraryPrefs".into()),
    }
}

fn save_roots(paths: Vec<String>) -> Result<Vec<String>, String> {
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(PREF_KEY)
        .map_err(|_| "libraryPrefs")?;
    if paths.is_empty() {
        key.delete_value(FOLDERS).map_err(|_| "libraryPrefs")?;
    } else {
        key.set_value(FOLDERS, &paths).map_err(|_| "libraryPrefs")?;
    }
    Ok(paths)
}

#[tauri::command]
pub fn remove_library_root(path: String) -> Result<Vec<String>, String> {
    let mut paths = library_roots()?;
    if let Some(index) = paths.iter().position(|p| p == &path) {
        paths.remove(index);
        return save_roots(paths);
    }
    Ok(paths)
}

// Only a native user selection can add roots. Never accept directory strings
// supplied by a JSON import, web content or a renderer command.
fn pick_folder(owner: usize) -> Result<Option<String>, String> {
    use windows_sys::Win32::{
        System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED},
        UI::Shell::{
            SHBrowseForFolderW, SHGetPathFromIDListEx, BIF_NEWDIALOGSTYLE, BIF_NONEWFOLDERBUTTON,
            BIF_RETURNONLYFSDIRS, BROWSEINFOW,
        },
    };
    let mut path = vec![0u16; 32768];
    unsafe {
        if CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) < 0 {
            return Err("dialogError".into());
        }
        let mut title = [0u16; 260];
        let info = BROWSEINFOW {
            hwndOwner: owner as _,
            pszDisplayName: title.as_mut_ptr(),
            lpszTitle: windows_sys::w!("KeyGuard"),
            ulFlags: BIF_NEWDIALOGSTYLE | BIF_RETURNONLYFSDIRS | BIF_NONEWFOLDERBUTTON,
            ..Default::default()
        };
        let item = SHBrowseForFolderW(&info);
        if item.is_null() {
            CoUninitialize();
            return Ok(None);
        }
        let ok = SHGetPathFromIDListEx(item, path.as_mut_ptr(), path.len() as u32, 0);
        CoTaskMemFree(item.cast());
        CoUninitialize();
        if ok == 0 {
            return Err("badFolder".into());
        }
    }
    let len = path.iter().position(|&u| u == 0).ok_or("badFolder")?;
    let chosen = String::from_utf16(&path[..len]).map_err(|_| "badFolder")?;
    if !valid_root(Path::new(&chosen)) {
        return Err("badFolder".into());
    }
    Ok(Some(chosen))
}
fn valid_root(path: &Path) -> bool {
    path.parent().is_some() && safe_path(path) && path.is_dir()
}

// A one-time move must not register either folder for future discovery.
#[tauri::command]
pub async fn pick_migration_folder(window: tauri::Window) -> Result<Option<String>, String> {
    let owner = window.hwnd().map_err(|_| "dialogError")?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || pick_folder(owner))
        .await
        .map_err(|_| "dialogError")?
}

#[tauri::command]
pub async fn add_library_root(window: tauri::Window) -> Result<Vec<String>, String> {
    let owner = window.hwnd().map_err(|_| "dialogError")?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || {
        let mut paths = library_roots()?;
        if paths.len() >= ROOT_LIMIT {
            return Err("folderLimit".into());
        }
        if let Some(path) = pick_folder(owner)? {
            if !paths.iter().any(|p| path_key(p) == path_key(&path)) {
                paths.push(path);
                return save_roots(paths);
            }
        }
        Ok(paths)
    })
    .await
    .map_err(|_| "dialogError")?
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PathState {
    Available,
    Missing,
    Skipped,
}

fn local_exe(path: &Path) -> bool {
    inspect_path(path, true) == PathState::Available
}

#[tauri::command]
pub async fn check_game_paths(paths: Vec<String>) -> Result<Vec<PathState>, String> {
    if paths.len() > 512
        || paths
            .iter()
            .any(|s| s.len() > 131068 || !s.to_ascii_lowercase().ends_with(".exe"))
    {
        return Err("invalidPath".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .map(|p| inspect_path(Path::new(p), true))
            .collect()
    })
    .await
    .map_err(|_| "scanError".into())
}

fn source(platform: &str, id: &str) -> Option<String> {
    let value = format!("{platform}:{id}");
    (!id.is_empty() && value.encode_utf16().count() <= 128 && !value.chars().any(char::is_control))
        .then_some(value)
}

fn gog_install(id: &str, name: &str, base: PathBuf, exe: PathBuf) -> Option<Install> {
    if !valid_root(&base) || name.trim().is_empty() {
        return None;
    }
    let exe = base.join(exe);
    let parent = path_key(&base.to_string_lossy());
    let launch = (path_key(&exe.to_string_lossy())
        .starts_with(&format!("{}\\", parent.trim_end_matches('\\')))
        && local_exe(&exe))
    .then_some(exe);
    Some(Install {
        platform: "GOG",
        source_id: source("gog", id),
        name: name.to_owned(),
        base,
        launch,
    })
}

fn gog_installs(progress: &Progress, report: &mut Report) -> Vec<Install> {
    let mut installs = Vec::new();
    for key in [
        r"SOFTWARE\WOW6432Node\GOG.com\Games",
        r"SOFTWARE\GOG.com\Games",
    ] {
        let Ok(games) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(key) else {
            continue;
        };
        for (i, id) in games.enum_keys().take(4097).enumerate() {
            if progress.cancelled() {
                return installs;
            }
            if i == 4096 {
                report.limited += 1;
                break;
            }
            let Ok(id) = id else {
                report.unreadable += 1;
                continue;
            };
            progress.checked.fetch_add(1, Ordering::Relaxed);
            let Ok(game) = games.open_subkey(&id) else {
                report.unreadable += 1;
                continue;
            };
            let field = |k: &str| game.get_value::<String, _>(k).unwrap_or_default();
            if let Some(install) = gog_install(
                &id,
                &field("gameName"),
                field("path").into(),
                field("exe").into(),
            ) {
                installs.push(install)
            } else {
                report.unreadable += 1
            }
        }
    }
    installs
}

fn custom_installs(root: &Path, progress: &Progress, report: &mut Report) -> Vec<Install> {
    let mut installs = Vec::new();
    if !valid_root(root) {
        report.unreadable += 1;
        return installs;
    }
    // Treat each direct subfolder as a possible game. A standalone EXE at
    // the root is also an entry, but never gives permission to scan its parent.
    for path in manifests(root, progress, report) {
        if progress.cancelled() {
            break;
        }
        if installs.len() >= 256 {
            report.limited += 1;
            break;
        }
        progress.checked.fetch_add(1, Ordering::Relaxed);
        if !ordinary(&path) {
            continue;
        }
        let (base, launch, name) = if path.is_dir() {
            (path.clone(), None, path.file_name())
        } else if local_exe(&path)
            && !skip_helper(
                &path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase(),
            )
        {
            (root.to_owned(), Some(path.clone()), path.file_stem())
        } else {
            continue;
        };
        installs.push(Install {
            platform: "Local",
            source_id: None,
            name: name.unwrap_or_default().to_string_lossy().into_owned(),
            base,
            launch,
        });
    }
    installs
}

fn skip_helper(name: &str) -> bool {
    [
        "unins",
        "setup",
        "redist",
        "crashreport",
        "crashpad",
        "anticheat",
        "unitycrash",
        "battleye",
        "prereq",
    ]
    .iter()
    .any(|s| name.contains(s))
}

fn ordinary(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.file_attributes() & 0x400 == 0)
}

// Never traverse a junction or a UNC path supplied by a launcher manifest.
fn safe_path(p: &Path) -> bool {
    inspect_path(p, false) == PathState::Available
}

// The scanner must never probe a network path or follow a junction. Only
// positive evidence of a missing local file warrants a repair suggestion.
fn inspect_path(p: &Path, require_exe: bool) -> PathState {
    use PathState::{Available, Missing, Skipped};
    if require_exe && !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) {
        return Skipped;
    }
    let mut c = p.components();
    if !matches!(c.next(),Some(Component::Prefix(pre)) if matches!(pre.kind(), Prefix::Disk(_)))
        || c.next() != Some(Component::RootDir)
    {
        return Skipped;
    }
    let root = [p.as_os_str().as_encoded_bytes()[0] as u16, 58, 92, 0];
    // Local removable, fixed and RAM disks only. Skip mapped network drives.
    if !matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3 | 6) {
        return Skipped;
    }
    let mut base = PathBuf::from(&p.as_os_str().to_string_lossy()[..3]);
    let mut is_file = false;
    for part in c {
        let Component::Normal(name) = part else {
            return Skipped;
        };
        // PathBuf::push would interpret a drive-like component as a new base.
        if name.as_encoded_bytes().contains(&b':') {
            return Skipped;
        }
        base.push(name);
        let metadata = match fs::symlink_metadata(&base) {
            Ok(m) if m.file_attributes() & 0x400 == 0 => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Missing,
            _ => return Skipped,
        };
        is_file = metadata.is_file();
    }
    if require_exe && !is_file {
        Missing
    } else {
        Available
    }
}

fn read(p: &Path) -> Option<String> {
    if !ordinary(p) || !p.is_file() {
        return None;
    }
    let mut data = String::new();
    fs::File::open(p)
        .ok()?
        .take(1048577)
        .read_to_string(&mut data)
        .ok()?;
    (data.len() <= 1048576).then(|| data.trim_start_matches('\u{feff}').to_owned())
}

fn pairs(s: &str) -> impl Iterator<Item = (&str, &str)> {
    s.lines().filter_map(|line| {
        let mut parts = line.trim().strip_prefix('"')?.split('"');
        let field = parts.next()?;
        if !parts.next()?.trim().is_empty() {
            return None;
        }
        Some((field, parts.next()?))
    })
}

fn relative(p: &Path) -> bool {
    p.components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir))
}

#[derive(Default)]
struct Progress {
    request: u32,
    cancelled: AtomicBool,
    checked: AtomicUsize,
}
impl Progress {
    fn cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }
}
static CURRENT: Mutex<Option<Arc<Progress>>> = Mutex::new(None);
static SCANNER: Mutex<()> = Mutex::new(());

#[tauri::command]
pub fn discovery_progress(request: u32) -> usize {
    CURRENT
        .lock()
        .unwrap()
        .as_ref()
        .filter(|job| job.request == request)
        .map_or(0, |job| job.checked.load(Ordering::Relaxed))
}

#[tauri::command]
pub fn cancel_discovery(request: u32) {
    if let Some(job) = CURRENT
        .lock()
        .unwrap()
        .as_ref()
        .filter(|job| job.request == request)
    {
        job.cancelled.store(true, Ordering::Relaxed);
    }
}

#[derive(Default, Serialize)]
pub struct Report {
    games: Vec<Entry>,
    limited: usize,
    unreadable: usize,
    invalid: usize,
    checked: usize,
}

fn manifests(dir: &Path, progress: &Progress, report: &mut Report) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        report.unreadable += 1;
        return vec![];
    };
    let mut files = Vec::new();
    for (i, entry) in entries.enumerate() {
        if progress.cancelled() {
            break;
        }
        if i == 4096 {
            report.limited += 1;
            break;
        }
        match entry {
            Ok(file) => files.push(file.path()),
            Err(_) => report.unreadable += 1,
        }
    }
    files.sort();
    files
}

fn executables(
    dir: &Path,
    budget: &mut usize,
    progress: &Progress,
    report: &mut Report,
) -> Vec<PathBuf> {
    // Reserve the first part of the budget for common executable locations.
    // A large folder of assets at the root must not hide Binaries/Win64.
    let mut queue = VecDeque::new();
    for hint in [
        r"Binaries\Win64",
        r"Binaries\Win32",
        r"bin\x64",
        r"bin\win64",
        "Win64",
        "bin",
        "Binaries",
    ] {
        let path = dir.join(hint);
        if safe_path(&path) && path.is_dir() {
            queue.push_back((path, Path::new(hint).components().count()))
        }
    }
    queue.push_back((dir.to_owned(), 0));
    let mut visited = BTreeSet::new();
    let mut found = Vec::new();
    let mut left = 5000;
    'walk: while let Some((base, depth)) = queue.pop_front() {
        if progress.cancelled() {
            break;
        }
        if !visited.insert(path_key(&base.to_string_lossy())) {
            continue;
        }
        let Ok(entries) = fs::read_dir(&base) else {
            report.unreadable += 1;
            continue;
        };
        for entry in entries {
            if progress.cancelled() {
                break 'walk;
            }
            if left == 0 || *budget == 0 {
                report.limited += 1;
                break 'walk;
            }
            *budget -= 1;
            left -= 1;
            progress.checked.fetch_add(1, Ordering::Relaxed);
            let Ok(entry) = entry else {
                report.unreadable += 1;
                continue;
            };
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if skip_helper(&name) {
                continue;
            }
            let Ok(m) = entry.metadata() else {
                report.unreadable += 1;
                continue;
            };
            if m.file_attributes() & 0x400 != 0 {
                continue;
            }
            if m.is_dir() && depth < 4 {
                queue.push_back((entry.path(), depth + 1))
            } else if m.is_file() && name.ends_with(".exe") {
                found.push((
                    !name.ends_with("-shipping.exe"),
                    name.contains("launcher"),
                    depth,
                    std::cmp::Reverse(m.len()),
                    entry.path(),
                ));
            }
        }
    }
    found.sort();
    if found.len() > 12 {
        report.limited += 1
    }
    found.into_iter().take(12).map(|v| v.4).collect()
}

struct Install {
    platform: &'static str,
    source_id: Option<String>,
    name: String,
    base: PathBuf,
    launch: Option<PathBuf>,
}

fn epic_installs(dir: &Path, progress: &Progress, report: &mut Report) -> Vec<Install> {
    let mut installs = Vec::new();
    for file in manifests(dir, progress, report) {
        if progress.cancelled() {
            break;
        }
        if !file
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("item"))
        {
            continue;
        }
        progress.checked.fetch_add(1, Ordering::Relaxed);
        let Some(text) = read(&file) else {
            report.unreadable += 1;
            continue;
        };
        let Ok(e) = serde_json::from_str::<Epic>(&text) else {
            report.invalid += 1;
            continue;
        };
        if !relative(&e.launch_executable)
            || e.install_location.parent().is_none()
            || e.display_name.trim().is_empty()
        {
            report.invalid += 1;
            continue;
        }
        if !safe_path(&e.install_location) {
            report.unreadable += 1;
            continue;
        }
        let mut path = e.install_location.clone();
        for part in e.launch_executable.components() {
            if let Component::Normal(name) = part {
                path.push(name)
            }
        }
        let launch = (path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
            && safe_path(&path)
            && path.is_file())
        .then_some(path);
        installs.push(Install {
            platform: "Epic",
            source_id: source("epic", &e.app_name),
            name: e.display_name,
            base: e.install_location,
            launch,
        });
    }
    installs
}

fn scan(
    roots: Vec<PathBuf>,
    epic: Option<PathBuf>,
    progress: &Progress,
    include_local: bool,
) -> Report {
    let mut report = Report::default();
    let mut installs = Vec::new();
    let mut folders = BTreeSet::new();
    let mut scanned = BTreeSet::new();
    for root in roots {
        if progress.cancelled() {
            return report;
        }
        let apps = root.join("steamapps");
        if !safe_path(&apps) {
            continue;
        }
        if let Some(vdf) = read(&apps.join("libraryfolders.vdf")) {
            for (key, value) in pairs(&vdf).take(4096) {
                if key == "path"
                    || key.parse::<u32>().is_ok() && value.as_bytes().get(1) == Some(&b':')
                {
                    folders.insert(PathBuf::from(value.replace(r"\\", r"\")).join("steamapps"));
                }
            }
        }
        folders.insert(apps);
    }
    if folders.len() > 64 {
        report.limited += 1
    }
    for apps in folders.into_iter().take(64) {
        if progress.cancelled() {
            return report;
        }
        if !safe_path(&apps) {
            report.unreadable += 1;
            continue;
        }
        if !scanned.insert(path_key(&apps.to_string_lossy())) {
            continue;
        }
        for file in manifests(&apps, progress, &mut report) {
            if progress.cancelled() {
                return report;
            }
            let filename = file
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_lowercase();
            if filename.len() <= 16
                || !filename.starts_with("appmanifest_")
                || !filename.ends_with(".acf")
            {
                continue;
            }
            progress.checked.fetch_add(1, Ordering::Relaxed);
            let Some(text) = read(&file) else {
                report.unreadable += 1;
                continue;
            };
            let field = |key: &str| pairs(&text).find(|v| v.0 == key).map(|v| v.1);
            let (Some(name), Some(dir)) = (field("name"), field("installdir")) else {
                report.invalid += 1;
                continue;
            };
            if !relative(Path::new(dir))
                || dir.trim().is_empty()
                || dir == "."
                || name.trim().is_empty()
            {
                report.invalid += 1;
                continue;
            }
            let base = apps.join("common").join(dir);
            if !safe_path(&base) {
                report.unreadable += 1;
                continue;
            }
            installs.push(Install {
                platform: "Steam",
                source_id: source("steam", &filename[12..filename.len() - 4]),
                name: name.to_owned(),
                base,
                launch: None,
            });
        }
    }
    if let Some(dir) = epic.filter(|p| safe_path(p)) {
        installs.extend(epic_installs(&dir, progress, &mut report));
    }

    if include_local {
        installs.extend(gog_installs(progress, &mut report));
        match library_roots() {
            Ok(roots) => {
                for root in roots {
                    if progress.cancelled() {
                        return report;
                    }
                    installs.extend(custom_installs(Path::new(&root), progress, &mut report));
                }
            }
            Err(_) => report.unreadable += 1,
        }
    }
    collect_games(installs, progress, &mut report);
    report
}

fn collect_games(mut installs: Vec<Install>, progress: &Progress, report: &mut Report) {
    // Platform manifests own their explicit launchers and directory candidates.
    // A custom root can overlap a Steam installation without hiding its game ID.
    installs.sort_by_key(|i| i.platform == "Local");
    let mut seen = BTreeSet::new();
    installs.retain(|i| {
        i.platform == "Local"
            || i.launch
                .as_ref()
                .is_none_or(|path| seen.insert(path_key(&path.to_string_lossy())))
    });
    let mut budget = 150_000;
    let mut searched = BTreeSet::new();
    for install in installs {
        if progress.cancelled() {
            break;
        }
        let mut paths: Vec<_> = install.launch.into_iter().collect();
        let standalone = install.platform == "Local" && !paths.is_empty();
        if standalone && !seen.insert(path_key(&paths[0].to_string_lossy())) {
            continue;
        }
        if budget == 0 && !standalone {
            report.limited += 1
        } else if !standalone && searched.insert(path_key(&install.base.to_string_lossy())) {
            let extra = executables(&install.base, &mut budget, progress, report);
            paths.extend(
                extra
                    .into_iter()
                    .filter(|p| seen.insert(path_key(&p.to_string_lossy()))),
            );
        }
        let paths: Vec<_> = paths
            .into_iter()
            .filter_map(|p| p.to_str().map(str::to_owned))
            .collect();
        if !paths.is_empty() {
            report.games.push(Entry {
                platform: install.platform,
                source_id: install.source_id,
                name: install
                    .name
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(128)
                    .collect(),
                paths,
            })
        }
    }
    report.games.sort_by_cached_key(|e| e.name.to_lowercase());
    report.checked = progress.checked.load(Ordering::Relaxed);
}

#[tauri::command]
pub async fn discover_games(request: u32) -> Result<Report, String> {
    let progress = Arc::new(Progress {
        request,
        ..Default::default()
    });
    if let Some(old) = CURRENT.lock().unwrap().replace(progress.clone()) {
        old.cancelled.store(true, Ordering::Relaxed);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = SCANNER.lock().unwrap();
        if progress.cancelled() {
            return Report::default();
        }
        let mut roots = Vec::new();
        for (hive, key, name) in [
            (HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
            (
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Valve\Steam",
                "InstallPath",
            ),
        ] {
            if let Ok(path) = RegKey::predef(hive)
                .open_subkey(key)
                .and_then(|k| k.get_value::<String, _>(name))
            {
                roots.push(PathBuf::from(path))
            }
        }
        if let Some(base) = env::var_os("ProgramFiles(x86)") {
            roots.push(PathBuf::from(base).join("Steam"))
        }
        scan(
            roots,
            env::var_os("ProgramData")
                .map(|d| PathBuf::from(d).join(r"Epic\EpicGamesLauncher\Data\Manifests")),
            &progress,
            true,
        )
    })
    .await
    .map_err(|_| "scanError".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_roots_and_gog_are_bounded_and_read_only() {
        let root = env::temp_dir().join(format!("kg-local-{}", std::process::id()));
        let child = root.join("Example");
        fs::create_dir_all(&child).unwrap();
        let file = child.join("client.exe");
        fs::write(&file, []).unwrap();
        fs::write(root.join("solo.exe"), []).unwrap();
        fs::write(root.join("setup.exe"), []).unwrap();
        let result = custom_installs(&root, &Progress::default(), &mut Report::default());
        assert_eq!(result.len(), 2);
        assert!(result
            .iter()
            .any(|e| e.launch.as_ref() == Some(&root.join("solo.exe"))));
        assert!(result.iter().any(|e| e.base == child && e.launch.is_none()));
        for exe in [file.clone(), PathBuf::from("client.exe")] {
            let gog = gog_install("777", "My Game", child.clone(), exe).unwrap();
            assert_eq!(gog.source_id.as_deref(), Some("gog:777"));
            assert_eq!(gog.launch, Some(file.clone()));
        }
        assert!(
            gog_install("777", "Test", child.clone(), root.join("solo.exe"))
                .unwrap()
                .launch
                .is_none()
        );
        assert!(!valid_root(Path::new(r"C:\")));
        assert!(!valid_root(Path::new(r"\\host\share\game")));
        assert!(!local_exe(Path::new(r"\\host\share\game.exe")));
        assert_eq!(
            inspect_path(Path::new(r"\\host\share\game.exe"), true),
            PathState::Skipped
        );
        assert!(!local_exe(Path::new(r"C:\D:\game.exe")));
        assert!(!local_exe(&root.join("setup.txt")));
        assert!(source("epic", &"a".repeat(128)).is_none());
        assert!(source("steam", "123\n").is_none());
        assert!(local_exe(&file));
        let states = [
            inspect_path(&file, true),
            inspect_path(&child.join("missing.exe"), true),
            inspect_path(&root.join("setup.txt"), true),
        ];
        assert_eq!(
            serde_json::to_value(states).unwrap(),
            serde_json::json!(["available", "missing", "skipped"])
        );
        assert!(!local_exe(&child.join("missing.exe")));
        assert!(!local_exe(&root.join(r"..\another\example.exe")));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn overlapping_local_folder_keeps_platform_id() {
        let base = env::temp_dir().join(format!("kg-overlap-{}", std::process::id()));
        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("Game.exe"), []).unwrap();
        let mut report = Report::default();
        let progress = Progress::default();
        let mut installs = custom_installs(&base, &progress, &mut report);
        assert_eq!(installs.len(), 1);
        installs.push(Install {
            platform: "Steam",
            source_id: source("steam", "123"),
            name: "Demo".to_owned(),
            base: base.clone(),
            launch: None,
        });
        collect_games(installs, &progress, &mut report);
        assert_eq!(report.games.len(), 1);
        assert_eq!(report.games[0].source_id.as_deref(), Some("steam:123"));
        assert_eq!(report.games[0].paths.len(), 1);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn epic_launchers_precede_all_directory_candidates() {
        let root = env::temp_dir().join(format!("kg-shared-{}", std::process::id()));
        let game = root.join("shared");
        fs::create_dir_all(&game).unwrap();
        for (first, second) in [("Alpha", "Beta"), ("Beta", "Alpha")] {
            for (i, name) in [first, second].iter().enumerate() {
                let exe = format!("{name}.exe");
                fs::write(game.join(&exe), []).unwrap();
                let item = serde_json::json!({"DisplayName":name,"InstallLocation":game,"LaunchExecutable":exe});
                fs::write(root.join(format!("{i}.item")), item.to_string()).unwrap();
            }
            let report = scan(vec![], Some(root.clone()), &Progress::default(), false);
            assert_eq!(report.games.len(), 2);
            for entry in report.games {
                assert_eq!(entry.paths.len(), 1);
                assert!(entry.paths[0].ends_with(&format!("{}.exe", entry.name)));
            }
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn known_bin_survives_a_tight_budget_and_scan_can_stop() {
        let root = env::temp_dir().join(format!("kg-budget-{}", std::process::id()));
        let bin = root.join(r"Binaries\Win64");
        fs::create_dir_all(&bin).unwrap();
        let exe = bin.join("Demo.exe");
        fs::write(&exe, []).unwrap();
        for n in 0..8 {
            fs::write(root.join(format!("asset{n}")), []).unwrap()
        }
        let mut report = Report::default();
        let progress = Progress::default();
        let mut budget = 2;
        assert_eq!(
            executables(&root, &mut budget, &progress, &mut report),
            vec![exe]
        );
        assert_eq!(report.limited, 1);
        assert_eq!(progress.checked.load(Ordering::Relaxed), 2);
        progress.cancelled.store(true, Ordering::Relaxed);
        let mut budget = 100;
        assert!(executables(&root, &mut budget, &progress, &mut report).is_empty());
        assert_eq!(budget, 100);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn discovers_secondary_steam_and_epic_and_skips_invalid_entries() {
        let base = env::temp_dir().join(format!("kg-lib-{}", std::process::id()));
        let apps = base.join("steamapps");
        let other = base.join("other");
        let secondary = other.join("steamapps");
        let bin = secondary.join(r"common\Demo\Binaries\Win64");
        fs::create_dir_all(&apps).unwrap();
        fs::create_dir_all(&bin).unwrap();
        fs::write(
            apps.join("libraryfolders.vdf"),
            format!("\"path\"  {:?}", other),
        )
        .unwrap();
        fs::write(
            secondary.join("appmanifest_1.acf"),
            "\"name\" \"Example\"\n\"installdir\" \"Demo\"",
        )
        .unwrap();
        for name in ["demo.exe", "setup.exe", "demo-shipping.exe"] {
            fs::write(bin.join(name), []).unwrap()
        }
        fs::write(base.join("empty.item"), "broken").unwrap();
        fs::write(base.join("game.item"),serde_json::json!({"DisplayName":"Epic Game","InstallLocation":apps,"LaunchExecutable":"game.exe"}).to_string()).unwrap();
        fs::write(apps.join("game.exe"), []).unwrap();
        let report = scan(
            vec![base.clone(), base.clone()],
            Some(base.clone()),
            &Progress::default(),
            false,
        );
        assert_eq!(report.invalid, 1);
        let found = report.games;
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].platform, "Epic");
        assert_eq!(found[1].paths.len(), 2);
        assert_eq!(found[1].source_id.as_deref(), Some("steam:1"));
        assert!(found[1].paths[0].ends_with("demo-shipping.exe"));
        assert!(!relative(Path::new(r"..\escape")));
        assert!(!safe_path(Path::new(r"\\server\games")));
        fs::remove_dir_all(base).unwrap();
    }
}
