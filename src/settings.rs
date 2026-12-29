use std::{
    io,
    ptr::{null, null_mut},
    sync::atomic::{AtomicBool, AtomicUsize, Ordering},
};
use windows_sys::{
    w,
    Win32::UI::{Controls::Dialogs::*, Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE},
    RegKey,
};

static LOCALE: AtomicUsize = AtomicUsize::new(0);
pub fn loc(words: [&'static str; 4]) -> &'static str {
    words[LOCALE.load(Ordering::Relaxed)]
}
pub const TITLES: [&str; 4] = [
    "KeyGuard · 快捷键防误触",
    "KeyGuard · Shortcut guard",
    "KeyGuard · 快速鍵防誤觸",
    "KeyGuard · ショートカット保護",
];

#[tauri::command]
pub fn language(window: tauri::Window, locale: String) {
    let n = match locale.as_str() {
        "en" => 1,
        "zh-TW" => 2,
        "ja" => 3,
        _ => 0,
    };
    LOCALE.store(n, Ordering::Relaxed);
    crate::wake();
    let _ = window.set_title(TITLES[n]);
}

fn launch_command(path: &str) -> String {
    format!("\"{path}\" --tray")
}

fn user_startup(change: Option<bool>) -> io::Result<&'static str> {
    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const ENTRY: &str = "SevenJL.KeyGuard";
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let key = match user.open_subkey_with_flags(
        RUN,
        if change.is_some() {
            KEY_READ | KEY_SET_VALUE
        } else {
            KEY_READ
        },
    ) {
        Ok(key) => key,
        Err(e) if e.kind() == io::ErrorKind::NotFound && change == Some(true) => {
            user.create_subkey(RUN)?.0
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok("off"),
        Err(e) => return Err(e),
    };
    let command = launch_command(&std::env::current_exe()?.to_string_lossy());
    if change == Some(true) && command.encode_utf16().count() > 260 {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "longStartup"));
    }
    match change {
        Some(true) => key.set_value(ENTRY, &command)?,
        Some(false) => match key.delete_value(ENTRY) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        },
        None => {}
    }
    match key.get_value::<String, _>(ENTRY) {
        Ok(value) => Ok(if value == command { "current" } else { "stale" }),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok("off"),
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub fn startup(enabled: Option<bool>) -> Result<&'static str, String> {
    user_startup(enabled).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn tray_start() -> bool {
    static FIRST: AtomicBool = AtomicBool::new(true);
    FIRST.swap(false, Ordering::AcqRel)
        && std::env::args_os().any(|arg| arg == "--tray")
        && matches!(user_startup(None), Ok("current"))
}

#[tauri::command]
pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
pub fn open_release() -> Result<(), String> {
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            w!("open"),
            w!("https://github.com/SevenJL/keyguard/releases/latest"),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("Could not open browser".into());
    }
    Ok(())
}

// Query the running executable only. No path or certificate details leave
// this command. Do not contact a CA just to prepare a support report.
fn trust_result(code: i32) -> &'static str {
    use windows_sys::Win32::Foundation::*;
    match code {
        0 => "trusted",
        TRUST_E_NOSIGNATURE => "unsigned",
        CERT_E_UNTRUSTEDROOT => "untrusted_root",
        CERT_E_EXPIRED => "expired",
        TRUST_E_BAD_DIGEST => "bad_digest",
        TRUST_E_EXPLICIT_DISTRUST => "distrusted",
        _ => "unknown",
    }
}

fn check_signature() -> &'static str {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Security::WinTrust::*;
    let Ok(exe) = std::env::current_exe() else {
        return "unknown";
    };
    let path: Vec<_> = exe.as_os_str().encode_wide().chain([0]).collect();
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: std::mem::size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: path.as_ptr(),
        ..Default::default()
    };
    let mut data = WINTRUST_DATA {
        cbStruct: std::mem::size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwProvFlags: WTD_CACHE_ONLY_URL_RETRIEVAL,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        dwStateAction: WTD_STATEACTION_VERIFY,
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: path, file and data live until the corresponding close action.
    unsafe {
        let result = WinVerifyTrust(null_mut(), &mut action, (&raw mut data).cast());
        data.dwStateAction = WTD_STATEACTION_CLOSE;
        WinVerifyTrust(null_mut(), &mut action, (&raw mut data).cast());
        trust_result(result)
    }
}

#[tauri::command]
pub async fn signature_status() -> &'static str {
    tauri::async_runtime::spawn_blocking(check_signature)
        .await
        .unwrap_or("unknown")
}

fn atomic_write(path: &std::path::Path, data: &str) -> io::Result<()> {
    use std::io::Write;
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)?;
    let result = file
        .write_all(data.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| std::fs::rename(&temp, path));
    if result.is_err() {
        let _ = std::fs::remove_file(temp);
    }
    result
}

#[tauri::command]
pub async fn export_config(window: tauri::Window, data: String) -> Result<bool, String> {
    let invalid = "Invalid configuration or file exceeds 1 MiB";
    if data.len() > 1_048_576 {
        return Err(invalid.into());
    }
    let json: serde_json::Value = serde_json::from_str(&data).map_err(|_| invalid)?;
    let filename = match json["format"].as_str() {
        Some("keyguard-1" | "keyguard-2" | "keyguard-rules-1") => "KeyGuard.json",
        Some("keyguard-diagnostics-1") => "KeyGuard-diagnostics.json",
        _ => return Err(invalid.into()),
    };
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || unsafe {
        let mut buf = vec![0u16; 32768];
        for (slot, c) in buf.iter_mut().zip(filename.encode_utf16()) {
            *slot = c;
        }
        let mut dialog = OPENFILENAMEW {
            lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
            hwndOwner: owner as _,
            lpstrFilter: w!("KeyGuard (*.json)\0*.json\0"),
            lpstrDefExt: w!("json"),
            lpstrFile: buf.as_mut_ptr(),
            nMaxFile: buf.len() as u32,
            Flags: OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
            ..Default::default()
        };
        if GetSaveFileNameW(&mut dialog) == 0 {
            return match CommDlgExtendedError() {
                0 => Ok(false),
                n => Err(format!("Save dialog error {n}")),
            };
        }
        let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let path = String::from_utf16(&buf[..n]).map_err(|e| e.to_string())?;
        if !path.to_lowercase().ends_with(".json") {
            return Err("Choose a .json file".into());
        }
        atomic_write(std::path::Path::new(&path), &data).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn trust_failures_are_not_reported_as_verified() {
        use windows_sys::Win32::Foundation::*;
        assert_eq!(super::trust_result(0), "trusted");
        assert_eq!(super::trust_result(TRUST_E_NOSIGNATURE), "unsigned");
        assert_eq!(super::trust_result(CERT_E_UNTRUSTEDROOT), "untrusted_root");
        assert_eq!(super::trust_result(TRUST_E_BAD_DIGEST), "bad_digest");
        assert_eq!(super::trust_result(1), "unknown");
    }
    #[test]
    fn atomic_replacement() {
        let path = std::env::temp_dir().join(format!("keyguard-test-{}.json", std::process::id()));
        super::atomic_write(&path, "old").unwrap();
        super::atomic_write(&path, "new").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "new");
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn startup_quotes_paths_and_does_not_enable_protection() {
        assert_eq!(
            super::launch_command(r"C:\My Apps\KeyGuard.exe"),
            r#""C:\My Apps\KeyGuard.exe" --tray"#
        );
    }
}
