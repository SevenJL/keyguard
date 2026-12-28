use std::{
    io,
    ptr::{null, null_mut},
    sync::atomic::{AtomicBool, Ordering},
};
use windows_sys::{
    w,
    Win32::UI::{Controls::Dialogs::*, Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE},
    RegKey,
};

static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn english() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn language(window: tauri::Window, english: bool) {
    ENGLISH.store(english, Ordering::Relaxed);
    let _ = window.set_title(if english {
        "KeyGuard · Shortcut guard"
    } else {
        "KeyGuard · 快捷键防误触"
    });
}

fn launch_command(path: &str) -> String {
    format!("\"{path}\" --tray")
}

fn user_startup(change: Option<bool>) -> io::Result<bool> {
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
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    let command = launch_command(&std::env::current_exe()?.to_string_lossy());
    match change {
        Some(true) => key.set_value(ENTRY, &command)?,
        Some(false) => match key.delete_value(ENTRY) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        },
        None => {}
    }
    match key.get_value::<String, _>(ENTRY) {
        Ok(value) => Ok(value == command),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub fn startup(enabled: Option<bool>) -> Result<bool, String> {
    user_startup(enabled).map_err(|e| e.to_string())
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

#[tauri::command]
pub async fn export_config(window: tauri::Window, data: String) -> Result<bool, String> {
    if data.len() > 1_048_576
        || !serde_json::from_str::<serde_json::Value>(&data)
            .is_ok_and(|j| j["format"] == "keyguard-1")
    {
        return Err("Invalid configuration or file exceeds 1 MiB".into());
    }
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || unsafe {
        let mut buf = vec![0u16; 32768];
        for (slot, c) in buf.iter_mut().zip("KeyGuard.json".encode_utf16()) {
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
        std::fs::write(path, data).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn startup_quotes_paths_and_does_not_enable_protection() {
        assert_eq!(
            super::launch_command(r"C:\My Apps\KeyGuard.exe"),
            r#""C:\My Apps\KeyGuard.exe" --tray"#
        );
    }
}
