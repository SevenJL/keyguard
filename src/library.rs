use crate::games::path_key;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeSet, VecDeque},
    env, fs,
    io::Read,
    os::windows::fs::MetadataExt,
    path::{Component, Path, PathBuf, Prefix},
};
use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
use winreg::{
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE},
    RegKey,
};

#[derive(Serialize, Debug)]
pub struct Entry {
    platform: &'static str,
    name: String,
    paths: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Epic {
    display_name: String,
    install_location: PathBuf,
    launch_executable: PathBuf,
}

fn ordinary(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.file_attributes() & 0x400 == 0)
}

// Never traverse a junction or a UNC path supplied by a launcher manifest.
fn safe_path(p: &Path) -> bool {
    let mut c = p.components();
    if !matches!(c.next(),Some(Component::Prefix(pre)) if matches!(pre.kind(), Prefix::Disk(_)))
        || c.next() != Some(Component::RootDir)
    {
        return false;
    }
    let root = [p.as_os_str().as_encoded_bytes()[0] as u16, 58, 92, 0];
    // Local removable, fixed and RAM disks only. Skip mapped network drives.
    if !matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3 | 6) {
        return false;
    }
    let mut base = PathBuf::from(&p.as_os_str().to_string_lossy()[..3]);
    c.all(|part| {
        matches!(part, Component::Normal(_)) && {
            base.push(part);
            ordinary(&base)
        }
    })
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

fn executables(dir: &Path, budget: &mut usize) -> Vec<PathBuf> {
    let mut queue = VecDeque::from([(dir.to_owned(), 0)]);
    let mut found = Vec::new();
    let mut left = 5000;
    while let Some((base, depth)) = queue.pop_front() {
        if *budget == 0 || left == 0 {
            break;
        }
        for entry in fs::read_dir(base).into_iter().flatten().flatten() {
            *budget -= 1;
            left -= 1;
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if ![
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
            {
                if let Ok(m) = entry.metadata() {
                    if m.file_attributes() & 0x400 == 0 {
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
            }
            if *budget == 0 || left == 0 {
                break;
            }
        }
    }
    found.sort();
    found.into_iter().take(12).map(|v| v.4).collect()
}

fn scan(roots: Vec<PathBuf>, epic: Option<PathBuf>) -> Vec<Entry> {
    let mut games = Vec::new();
    let mut seen = BTreeSet::new();
    let mut budget = 150_000;
    let mut add = |platform, name: &str, paths: Vec<PathBuf>| {
        let paths: Vec<_> = paths
            .into_iter()
            .filter_map(|p| p.to_str().map(str::to_owned))
            .filter(|p| seen.insert(path_key(p)))
            .collect();
        if !paths.is_empty() && !name.trim().is_empty() {
            games.push(Entry {
                platform,
                name: name.chars().filter(|c| !c.is_control()).take(128).collect(),
                paths,
            })
        }
    };
    let mut folders = BTreeSet::new();
    let mut scanned = BTreeSet::new();
    for root in roots {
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
    for apps in folders.into_iter().take(64).filter(|p| safe_path(p)) {
        if !scanned.insert(path_key(&apps.to_string_lossy())) {
            continue;
        }
        for file in fs::read_dir(apps.as_path())
            .into_iter()
            .flatten()
            .flatten()
            .take(4096)
        {
            if budget == 0 {
                break;
            }
            let filename = file.file_name().to_string_lossy().to_lowercase();
            if !filename.starts_with("appmanifest_") || !filename.ends_with(".acf") {
                continue;
            }
            let Some(text) = read(&file.path()) else {
                continue;
            };
            let Some((_, name)) = pairs(&text).find(|v| v.0 == "name") else {
                continue;
            };
            let Some((_, dir)) = pairs(&text).find(|v| v.0 == "installdir") else {
                continue;
            };
            if !relative(Path::new(dir)) || dir.trim().is_empty() || dir == "." {
                continue;
            }
            let base = apps.join("common").join(dir);
            if safe_path(&base) {
                add("Steam", name, executables(&base, &mut budget))
            }
        }
    }
    if let Some(dir) = epic.filter(|p| safe_path(p)) {
        for file in fs::read_dir(dir).into_iter().flatten().flatten().take(4096) {
            if !file
                .file_name()
                .to_string_lossy()
                .to_lowercase()
                .ends_with(".item")
            {
                continue;
            }
            let Some(e) = read(&file.path()).and_then(|s| serde_json::from_str::<Epic>(&s).ok())
            else {
                continue;
            };
            if !relative(&e.launch_executable)
                || !safe_path(&e.install_location)
                || e.install_location.parent().is_none()
            {
                continue;
            }
            let mut launch = e.install_location.clone();
            for part in e.launch_executable.components() {
                if let Component::Normal(name) = part {
                    launch.push(name)
                }
            }
            let mut paths = Vec::new();
            if launch
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
                && safe_path(&launch)
                && launch.is_file()
            {
                paths.push(launch)
            }
            paths.extend(executables(&e.install_location, &mut budget));
            add("Epic", &e.display_name, paths)
        }
    }
    games.sort_by_cached_key(|e| e.name.to_lowercase());
    games
}

#[tauri::command]
pub async fn discover_games() -> Result<Vec<Entry>, String> {
    tauri::async_runtime::spawn_blocking(|| {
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
        )
    })
    .await
    .map_err(|_| "scanError".into())
}

#[cfg(test)]
mod tests {
    use super::*;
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
        let found = scan(vec![base.clone(), base.clone()], Some(base.clone()));
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].platform, "Epic");
        assert_eq!(found[1].paths.len(), 2);
        assert!(found[1].paths[0].ends_with("demo-shipping.exe"));
        assert!(!relative(Path::new(r"..\escape")));
        assert!(!safe_path(Path::new(r"\\server\games")));
        fs::remove_dir_all(base).unwrap();
    }
}
