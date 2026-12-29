# KeyGuard for Windows

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[MIT](LICENSE) · [简体中文](README.md)

KeyGuard helps prevent accidental window switches, game exits and Start menu pop-ups. It is a Windows desktop app built with Rust and Tauri 2. Choose **设置 → 界面语言 → English** to switch the interface and tray menu to English.

**[Download the latest KeyGuard for Windows x64 (EXE)](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [Release notes](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 checksum](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

[Code signing policy](CODE_SIGNING.md) · [Privacy policy and removal](PRIVACY.md#controls-and-removal)

> [!IMPORTANT]
> Press **Ctrl + Shift + F11** or choose **Stop protection** from the tray to stop any mode, even during a timed pause. Protection stays off until manually enabled again.

![KeyGuard in dark mode comparing sample scan data](docs/preview-en.png)

## [v0.5.1](https://github.com/SevenJL/keyguard/releases/tag/v0.5.1) shortcut, game detection and backup fixes

- With both Win and Win+D blocked, allowing Win+D once no longer sends D on its own. An unrelated modifier between taps cancels a double tap.
- **Tools → Exceptions** groups conflicts by main key and shows the winning rule. Shortcut tests explain pass-key priority. Diagnostics reports failed or partial hold inputs.
- Library scans prioritize common Steam executable folders and recognize distinct Epic launchers in the same directory. You can track progress, cancel a scan and see why entries were skipped.
- Backup errors preserve existing history and show a warning. Preview changes to rules, paths and exceptions before importing. Search by exception or match type.

To upgrade, exit KeyGuard and replace the EXE. Your profiles stay in place. If you move the EXE, check the startup path in Settings. See the [changelog](CHANGELOG.md).

## [v0.5.0](https://github.com/SevenJL/keyguard/releases/tag/v0.5.0) game libraries, exceptions and automatic backups

- Open **Tools → Games** to scan local Steam and Epic manifests. Confirm the EXEs before adding multiple profiles. Each starts with global rules and no gesture exceptions.
- In **Tools → Exceptions**, choose **Double tap** for Alt + Tab. Release a short tap and press again within 400 ms. **Hold** on Win sends one key press and release when you let go after at least 800 ms. Some games reject synthetic input. Both options are off by default and apply per rule and profile.
- Check the same panel for overlapping rules, blocked Win combinations, one-time pass priority and registered shortcuts.
- **Settings → Automatic backups** keeps up to ten distinct previous configurations locally. Stop protection to preview and confirm a restore. Full exports include exceptions and personal paths. Shared rules omit both.

## [v0.4.1](https://github.com/SevenJL/keyguard/releases/tag/v0.4.1) recovery and background performance

If a saved profile fails validation, choose **Recover profiles** to preview usable games, undo the last change or import a full backup. Recovery requires confirmation and keeps the most recent damaged copy locally. KeyGuard now caches fullscreen exclusions and stops periodic polling when protection is off.

## New in v0.4.0

- Under **Selected**, switch a rule from Exact to Inclusive to allow extra modifiers. For example, Alt + F4 can still be blocked while holding Shift. Exact remains the default.
- **Allow once** lets a matching rule through once within ten seconds. Choose a rule in the main window or arm the next match from the tray. Optional Ctrl + Shift + F9 or F10 toggles this while protection applies.
- **Tools → Profiles** lets you merge or replace rules from templates or other profiles. Preview changes before applying to one game or all games. Disable individual profiles from Edit.
- **Tools → Scope** can require fullscreen for linked games. Fullscreen mode has its own EXE exclusion list.
- **Tools → Diagnostics** checks the next foreground app within 15 seconds. You can link an unrecognized game, check the live hook with F8 or stop and restart protection. A successful check confirms one response.
- **Library** lists common assignments. **Scan → History** lets you pin a baseline and compare the last ten successful scans in memory. These clues cannot identify the owner of a hotkey.
- **Settings** supports undoing the last change, sharing just the edited rules without paths, importing old backups and selecting English, Simplified Chinese, Traditional Chinese or Japanese.

## Run on Windows x64

Download and run [KeyGuard-windows-x64.exe](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe). No GitHub account or extraction is required. Install the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if missing.

**v0.5.1 uses the maintainer's temporary self-signed certificate and a DigiCert timestamp.** Windows may show an unknown publisher warning. SignPath Foundation did not sign this release. Do not install a root certificate to suppress the warning. [Check the signature](CODE_SIGNING.md#verify-a-download) and compare the output of `Get-FileHash .\KeyGuard-windows-x64.exe -Algorithm SHA256` with the checksum on the [release page](https://github.com/SevenJL/keyguard/releases/latest).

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

Full backups contain game names and full paths, which may include usernames. Keep backups private. Both launching in the tray at sign-in and checking GitHub at startup are opt-in. To arm protection at sign-in, explicitly enable both tray startup and automatic Games mode. Editing profiles revokes this opt-in. Manual launch starts with protection off. Update checks query the latest GitHub release and leave the download and installation to you.

Profiles store full executable paths locally. KeyGuard matches the foreground program by path, pauses if the path cannot be read, and keeps no history of foreground apps. Games sharing one executable cannot have different profiles. Rules apply across keyboards. Some elevated windows, secure system actions and games that read input directly may be unaffected. Check your game's rules before using keyboard utilities.

## Participate

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md) · [Changelog](CHANGELOG.md) · [Issues](https://github.com/SevenJL/keyguard/issues/new/choose)

[MIT license](LICENSE) © 2026 SevenJL
