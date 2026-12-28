# Privacy policy · 隐私政策

[KeyGuard](README.md) · [Code signing policy](CODE_SIGNING.md) · [Security contact](SECURITY.md)

## What KeyGuard processes

- **Shortcuts.** On launch and rescan, KeyGuard checks whether Windows can register a fixed list of global shortcuts. It immediately releases successful registrations. The current page keeps up to ten successful snapshots and a pinned baseline in memory. These are registration results, not a record of keys you typed.
- **Protection and capture.** While enabled, including waiting and pause states, the Windows keyboard hook tracks key state to apply rules, handle releases and preserve emergency controls. Per-rule and per-game counts stay in memory until the next protection session or exit. Explicit shortcut capture accepts a single combination in the foreground window for up to eight seconds. The optional F8 check tests a response in the KeyGuard window. KeyGuard does not store typed text or keystroke histories.
- **Optional exceptions.** A double tap or hold keeps one pending shortcut, window identifier and timing in memory. An accepted hold sends the main key down and up once through Windows. Neither feature saves a typing log.
- **Game discovery.** An explicit scan reads Steam installation paths from the registry, local Steam and Epic manifests and file metadata under game folders. It does not launch games or upload the library. Only selected games are added to profiles.
- **Application matching.** Game mode checks foreground windows and executable paths. Fullscreen mode checks window geometry and can consult paths for exclusions. The app picker lists visible applications. User-initiated diagnostics inspect the next external foreground window for up to 15 seconds. KeyGuard does not keep an activity log or upload these results.
- **Local storage.** The current user's WebView2 profile stores rules, profile names, executable paths, exclusions, preferences, up to ten previous configurations with timestamps, a separate undo copy and any explicit game auto-start choice. Clear automatic backups in Settings to remove that history. After confirmed recovery, it also keeps the most recent damaged configuration locally for manual inspection. The page session also tracks the edited profile and startup update check. Full JSON backups include potentially identifying paths. Rule-only exports omit names and paths. You choose the destination. A synced or shared folder may make files available to others.

## Network and third parties

The app has no account, analytics service, cloud profile sync or remote keystroke collection. Manual update checks and optional checks at startup send a request to [GitHub's latest release endpoint](https://api.github.com/repos/SevenJL/keyguard/releases/latest). Automatic checks are off by default. GitHub receives ordinary connection data such as the IP address and HTTP headers. KeyGuard sends no rules, typed text, scan results or game paths in that request. Opening a release page uses the default browser. See the [GitHub Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

KeyGuard uses Microsoft Edge WebView2 and Windows services, which may perform their own maintenance, reputation and certificate checks under the [Microsoft Privacy Statement](https://privacy.microsoft.com/privacystatement). SignPath is used by the maintainer during release signing. Installed copies of KeyGuard do not send user data to SignPath. See the [SignPath Privacy Policy](https://signpath.io/privacy-policy).

## Controls and removal

Press **Ctrl + Shift + F11** or stop protection from the tray. Close KeyGuard to end the process and clear its in-memory session. Sign-in startup is off by default. Opting in writes the current executable path with `--tray` to the current user's `SevenJL.KeyGuard` Run entry. Turn it off before moving or deleting the executable. Automatic game protection requires a separate opt-in.

To uninstall, disable startup, exit KeyGuard and delete its EXE. For a complete local reset, with the app closed, remove only KeyGuard's WebView2 data under `%LOCALAPPDATA%\local.keyguard.desktop\EBWebView` if using the default location, plus any backup files you exported. Do not remove the shared WebView2 runtime. See [removal instructions](docs/usage.md#卸载与清除数据). Report privacy concerns through [SECURITY.md](SECURITY.md).

## 中文说明

KeyGuard 在本机探测快捷键占用。开启保护后，包括等待和暂停期间，键盘钩子维护按键状态以便拦截规则、处理松开和紧急解除。手动录入只在前台接收一个组合，最多 8 秒。扫描快照和拦截计数只在内存中维护，不保存输入文本、按键历史或前台活动日志。

双击或长按在内存中暂存一条待判定的组合、窗口标识和时间。长按符合条件时向 Windows 发送一次主键按下和松开。主动扫描游戏库时会读取 Steam 注册表路径、Steam 与 Epic 安装清单及目录下的文件信息。扫描不会启动游戏或上传游戏库，只有确认添加的游戏才会写入配置。

游戏识别、全屏排除及窗口诊断会在本机处理窗口信息和程序路径。诊断在用户点击后等待最多 15 秒。WebView2 本地存储会保存规则、路径、偏好、可在设置中清空的最多 10 份带时间的历史配置、独立的上一步配置以及用户明确选择的启动设置。确认恢复后，本机还会保留最近一份异常配置原文，便于手动核对。完整备份和异常原文可能包含用户名和私人路径，分享时建议只导出规则。

启动时检查更新默认关闭。手动或主动开启自动检查时，GitHub 会收到网络连接信息，不会收到游戏路径、输入内容或规则。打开发布页使用系统浏览器。Windows 和 WebView2 自身的联网行为由微软管理。应用运行时不向 SignPath 发送用户数据。第三方隐私政策见上文。

登录启动默认关闭。启用后会写入当前用户的登录启动项。可随时关闭，并按[卸载与清除数据](docs/usage.md#卸载与清除数据)移除本地资料。
