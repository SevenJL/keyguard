# KeyGuard for Windows

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[MIT](LICENSE) · [简体中文](README.md)

KeyGuard helps prevent accidental window switches, game exits and Start menu pop-ups. It is a Windows desktop app built with Rust and Tauri 2. Choose **设置 → 界面语言 → English** to switch the interface and tray menu to English.

**[Download the latest KeyGuard for Windows x64 (EXE)](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [Release notes](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 checksum](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

[Code signing policy](CODE_SIGNING.md) · [Privacy policy and removal](PRIVACY.md#controls-and-removal)

> [!IMPORTANT]
> Press **Ctrl + Shift + F11** or choose **Stop protection** from the tray to stop any mode, even during a timed pause. Protection stays off until manually enabled again.

![KeyGuard in dark mode comparing sample scan data](docs/preview-en.png)

## [v0.7.0](https://github.com/SevenJL/keyguard/releases/tag/v0.7.0) game diagnostics and profile management

| Goal | Where to start |
| --- | --- |
| Explain a shortcut | In **Tools → Diagnostics**, inspect the game window and select a combination. See the matching profile, pauses, winning rule and exceptions without sending keys or using up a pass. |
| Rebind a moved library | In **Tools → Games**, choose the old and new folders. Review conflicts, update checked paths and undo the batch if needed. Game files stay untouched. |
| Copy specific settings | Under **Compare profiles**, pick the shortcut list, matching, pass modes, exceptions or either timing. Names, paths, sources and enabled states stay with the target. |
| Calibrate a gesture | In **Timing and exceptions**, tap the test button twice or hold and release it. Review the suggestion before saving. |
| Pause until exit | With game protection on, select a running game under **Tools → Scope**. The pause survives focus changes and ends after the last matching instance exits. |
| Share a redacted report | Under **Diagnostics**, preview the local checks before saving JSON. Reports omit user names, paths, game names and specific shortcuts. |

[Full changelog](CHANGELOG.md) · [Download v0.7.0](https://github.com/SevenJL/keyguard/releases/download/v0.7.0/KeyGuard-windows-x64.exe)

## Game profiles and shortcut exceptions

| Goal | How to do it |
| --- | --- |
| Add installed games | Open **Tools → Games** to scan Steam, Epic, GOG or up to eight local folders you select. Review each EXE before adding it. |
| Repair a moved game | Choose **Check game paths**. Review matches by source, filename or title, or pick the new EXE manually. Confirm the selected replacements. |
| Try a shortcut | Stop protection, open **Test keys** and start a 30-second rehearsal. The latest result clears when you leave the window. |
| Allow an exact exception | Set Alt + Tab to Inclusive. In **Tools → Exceptions → Timing and exceptions**, allow Alt + Shift + Tab. |
| Adjust timing | Choose the gesture per rule. Each profile can set its own double-tap interval (200–800 ms) and hold duration (400–2000 ms). |
| Disable synthetic input | Enable **Physical input only** in Settings. Hold rules block while enabled. Their settings are preserved. Double tap and Allow once still work. |
| Compare or restore one game | Compare profiles in **Tools → Profiles**. In Settings, preview a local snapshot or import a full backup and select a single game to restore. |
| Pause one game | Use **Pause games this session** in the tray. Stopping protection clears these pauses. Optional game switch tips are under **Tools → Scope** and default to off. |

> [!WARNING]
> Shortcuts can still run during rehearsal. Windows may handle them before KeyGuard sees them. For actions like Alt + F4, select the keys manually and test the rule.

Exit KeyGuard and replace the EXE to upgrade. Existing profiles keep the 400 ms double-tap and 800 ms hold defaults. If you move the EXE, check the startup path in Settings. See the [changelog](CHANGELOG.md).

## Everyday controls

- Select **Allow once** to pass the next match or a specific rule within ten seconds. You can also pause protection for 10, 30 or 60 seconds. Hold sends one main-key press and release through Windows. Some games ignore synthetic input.
- Preview template changes before applying them to one or all games. Automatic backups keep up to ten previous configurations. Shared rule files omit paths and gesture settings.
- Use **Tools → Diagnostics** to check the next foreground app or test the live hook with F8. Recovery lets you preview usable profiles or import a full backup.
- Choose English, Simplified Chinese, Traditional Chinese or Japanese and a light, dark or system theme in Settings.

## Run on Windows x64

Download and run [KeyGuard-windows-x64.exe](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe). No GitHub account or extraction is required. Install the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if missing.

**v0.7.0 uses the maintainer's temporary self-signed certificate and a DigiCert timestamp.** Windows may show an unknown publisher warning. SignPath Foundation did not sign this release. Do not install a root certificate to suppress the warning. [Check the signature](CODE_SIGNING.md#verify-a-download) and compare the output of `Get-FileHash .\KeyGuard-windows-x64.exe -Algorithm SHA256` with the checksum on the [release page](https://github.com/SevenJL/keyguard/releases/latest).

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
| Stats | Filter per-rule counts by game name or review totals until the next session or exit. Holding a key counts once. |
| Settings | Switch language and theme, export JSON or preview a backup before replacing profiles with protection off. |

In game mode, all enabled profiles with rules participate in matching. The editor selection does not decide which game is protected. The tray tooltip identifies the active profile. Minimizing keeps detection running and closing the window exits the app. Removing the last rule across all profiles stops game mode. In Exact mode, Alt + Shift + Tab needs a separate rule from Alt + Tab.

Holding a blocked Windows key keeps other rules such as Alt + Tab in effect. Search accepts shortcut modifiers in any order.

## Scope and privacy

At startup and on request, KeyGuard briefly tries to register 1,601 candidate shortcuts, releasing each successful registration immediately. Results can include system reservations. Scanning cannot identify owners or enumerate every in-game binding or firmware shortcut.

The low-level keyboard hook runs during protection and explicit shortcut capture. Capture ends after one shortcut, focus loss, cancellation or eight seconds. KeyGuard tracks held keys and block counts in memory. It stores selected rules locally in WebView2, keeps no typing history and sends no scan results to a server. It does not install drivers or change the system keyboard map.

Custom scan folders stay in the local Windows registry. Full backups contain game names, source IDs and full paths, which may include usernames. Keep backups private. Both launching in the tray at sign-in and checking GitHub at startup are opt-in. To arm protection at sign-in, explicitly enable both tray startup and automatic Games mode. Editing profiles revokes this opt-in. Manual launch starts with protection off. Update checks query the latest GitHub release and leave the download and installation to you.

Profiles store full executable paths locally. KeyGuard matches the foreground program by path, pauses if the path cannot be read, and keeps no history of foreground apps. Games sharing one executable cannot have different profiles. Rules apply across keyboards. Some elevated windows, secure system actions and games that read input directly may be unaffected. Check your game's rules before using keyboard utilities.

## Participate

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md) · [Changelog](CHANGELOG.md) · [Issues](https://github.com/SevenJL/keyguard/issues/new/choose)

[MIT license](LICENSE) © 2026 SevenJL
