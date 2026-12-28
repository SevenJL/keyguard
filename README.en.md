# KeyGuard for Windows

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[MIT](LICENSE) · [简体中文](README.md)

KeyGuard helps prevent accidental window switches, game exits and Start menu pop-ups. It is a Windows desktop app built with Rust and Tauri 2. Choose **设置 → 界面语言 → English** to switch the interface and tray menu to English.

**[Download the latest KeyGuard for Windows x64 (EXE)](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [Release notes](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 checksum](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

> [!IMPORTANT]
> Press **Ctrl + Shift + F11** or choose **Stop protection** from the tray to stop any mode, even during a timed pause. Protection stays off until manually enabled again.

![KeyGuard in dark mode comparing sample scan data](docs/preview-en.png)

## Run on Windows x64

Download and run [KeyGuard-windows-x64.exe](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe). No GitHub account or extraction is required. Install the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if missing.

This executable is unsigned. To verify the download, run `Get-FileHash .\KeyGuard-windows-x64.exe -Algorithm SHA256` in the download folder and compare the result with the checksum on the [release page](https://github.com/SevenJL/keyguard/releases/latest).

## Build from source

To build locally, install [Rust with the MSVC toolchain](https://rustup.rs/), the [Desktop development with C++ workload and Windows SDK](https://visualstudio.microsoft.com/visual-cpp-build-tools/), and Git. The UI is bundled at compile time. No Node.js or Tauri CLI is required.

```powershell
git clone https://github.com/SevenJL/keyguard.git
cd keyguard
cargo build --release --locked
.\target\release\keyguard.exe
```

## Quick start

| Control | Action |
| --- | --- |
| Global | Apply the global rules to all applications on the current desktop. |
| Games | Use independent profiles for matching foreground programs. Add a running game or browse for its EXE. Each new profile starts with a copy of the global rules. |
| Fullscreen | Use the global rules when the foreground client area exactly covers a monitor. This includes fullscreen browsers and videos. |
| Presets / Selected | Review the 24 presets or remove rules. The first launch selects both Windows keys, Alt + Tab, Alt + F4 and Ctrl + Esc. |
| Scan / Rescan | Compare two scans. Filter for added, released or unchanged hotkeys, hide Win combinations or show only selected or unnamed items. |
| Test keys | Choose or record a shortcut. Simulate the profile being edited without sending keys to a game. |
| Start / Stop / Pause | Protection starts off. Switching modes stops it. Pause for 10, 30 or 60 seconds, or resume early. |
| Stats | Review per-rule counts across profiles until the next session or exit. Holding a key counts once. |
| Settings | Switch language and theme, export JSON or preview a backup before replacing profiles with protection off. |

In game mode, all profiles with rules participate in matching. The editor selection does not decide which game is protected. The tray tooltip identifies the active profile. Minimizing keeps detection running and closing the window exits the app. Removing the last rule across all profiles stops game mode. Alt + Shift + Tab needs a separate rule from Alt + Tab.

Holding a blocked Windows key keeps other rules such as Alt + Tab in effect. Search accepts shortcut modifiers in any order.

## Scope and privacy

At startup and on request, KeyGuard briefly tries to register 1,601 candidate shortcuts, releasing each successful registration immediately. Results can include system reservations. Scanning cannot identify owners or enumerate every in-game binding or firmware shortcut.

The low-level keyboard hook runs during protection and explicit shortcut capture. Capture ends after one shortcut, focus loss, cancellation or eight seconds. KeyGuard tracks held keys and block counts in memory. It stores selected rules locally in WebView2, keeps no typing history and sends no scan results to a server. It does not install drivers or change the system keyboard map.

Backups contain game names and full paths, which may include usernames. Keep backups private. Both launching in the tray at sign-in and checking GitHub at startup are opt-in. Signing in never turns on protection. Update checks query the latest GitHub release and leave the download and installation to you.

Profiles store full executable paths locally. KeyGuard matches the foreground program by path, pauses if the path cannot be read, and keeps no history of foreground apps. Games sharing one executable cannot have different profiles. Rules apply across keyboards. Some elevated windows, secure system actions and games that read input directly may be unaffected. Check your game's rules before using keyboard utilities.

## Participate

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md) · [Changelog](CHANGELOG.md) · [Issues](https://github.com/SevenJL/keyguard/issues/new/choose)

[MIT license](LICENSE) © 2026 SevenJL
