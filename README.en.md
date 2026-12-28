# KeyGuard for Windows

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[MIT](LICENSE) · [简体中文](README.md)

KeyGuard helps prevent accidental window switches, game exits and Start menu pop-ups. It is a Windows desktop app built with Rust and Tauri 2. The interface is in Simplified Chinese.

**[Download the latest KeyGuard for Windows x64 (EXE)](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [Release notes](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 checksum](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

> [!IMPORTANT]
> Global mode affects all applications on the current desktop. Game mode applies rules only to configured foreground applications. Press **Ctrl + Shift + F11** to stop either mode, or right-click the tray shield and choose **立即解除保护**. Protection stays off until manually enabled again.

![KeyGuard waiting for a configured game, using sample profiles and scan data](docs/preview.png)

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
| 全局 / 指定游戏 | Switch between global and game-specific protection. Switching modes stops protection. |
| 添加游戏 | Choose a running program or browse for its EXE. New profiles copy the global selection and then save changes independently. |
| 编辑配置 / 管理 | Choose which rules to edit, rename a profile, bind additional EXEs or delete a profile. |
| 等待游戏 | No matching game is in front. Switch back to a configured game to resume automatically. |
| 常用快捷键 | Review the 24 presets. The first launch selects both Windows keys, Alt + Tab, Alt + F4 and Ctrl + Esc. |
| 扫描结果 / 重新扫描 | Inspect or refresh the list of global hotkeys reported as occupied. |
| 添加快捷键 | Choose modifiers and a main key to add a rule. |
| 已选择 | Review or remove selected rules. |
| 开启保护 / 解除保护 | Start or stop protection. The app remembers your selection and always starts with protection off. |

In game mode, all profiles with rules participate in matching. The editor selection does not decide which game is protected. The tray tooltip identifies the active profile. Minimizing keeps detection running and closing the window exits the app. Removing the last rule across all profiles stops game mode. Alt + Shift + Tab needs a separate rule from Alt + Tab.

Holding a blocked Windows key keeps other rules such as Alt + Tab in effect. Search accepts shortcut modifiers in any order.

## Scope and privacy

At startup and on request, KeyGuard briefly tries to register 1,601 candidate shortcuts, releasing each successful registration immediately. Results can include system reservations. Scanning cannot identify owners or enumerate every in-game binding or firmware shortcut.

The low-level keyboard hook runs only during protection. KeyGuard tracks held keys and a block count in memory. It stores selected rules locally in WebView2, keeps no typing history and sends no scan results to a server. It does not install drivers or change the system keyboard map.

Profiles store full executable paths locally. KeyGuard matches the foreground program by path, pauses if the path cannot be read, and keeps no history of foreground apps. Games sharing one executable cannot have different profiles. Rules apply across keyboards. Some elevated windows, secure system actions and games that read input directly may be unaffected. Check your game's rules before using keyboard utilities.

## Participate

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md) · [Changelog](CHANGELOG.md) · [Issues](https://github.com/SevenJL/keyguard/issues/new/choose)

[MIT license](LICENSE) © 2026 SevenJL
