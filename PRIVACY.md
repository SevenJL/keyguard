# Privacy policy · 隐私政策

[KeyGuard](README.md) · [Code signing policy](CODE_SIGNING.md) · [Security contact](SECURITY.md)

This policy describes KeyGuard v0.7.0. [中文说明](#中文说明)

## What KeyGuard processes

### Keyboard input

On launch and rescan, KeyGuard checks whether Windows can register a fixed list of global shortcuts. It immediately releases successful registrations. The current page keeps up to ten successful scans and a pinned baseline in memory. KeyGuard does not save typed text or keystroke histories.

While protection is enabled, including waiting and pause states, the Windows keyboard hook tracks key state to apply rules, handle releases and preserve emergency controls. Per-rule and per-game counts stay in memory until the next protection session or exit. A double tap or hold keeps one pending shortcut, window identifier and timing in memory. An accepted hold sends the main key down and up once through Windows. **Physical input only** disables these simulated events for all profiles and retains your saved hold rules.

Explicit capture accepts a single combination in the foreground window for up to eight seconds. The optional F8 check tests a response in the KeyGuard window. With protection off, the optional 30-second rehearsal evaluates shortcuts received by the foreground KeyGuard window and displays the latest prediction. It stops when the window loses focus. Rehearsal does not install a keyboard hook or block shortcuts. Windows and applications can still act on them.

### Game discovery and matching

A library scan reads Steam paths and GOG installation entries in the Windows registry, Steam and Epic manifests and file metadata under game folders, including any custom folders you selected. Checking game paths tests the configured executables. Confirmed missing local files can trigger a library scan to suggest replacements by game ID, filename or title. Network, linked and inaccessible paths are skipped. Path checks may reuse the latest scan in memory for up to 60 seconds. Manual scans always refresh the results. Scans do not launch games or upload the library. You choose which games to add and which replacements to apply.

Game mode checks foreground windows and executable paths. Fullscreen mode checks window geometry and can consult paths for exclusions. The app picker lists visible applications. User-initiated diagnostics inspect the next external foreground window for up to 15 seconds. KeyGuard does not keep an activity log or upload these results.

The tray and the Scope panel can pause individual games for the current protection session. These pauses stay in memory and clear when protection stops. Optional game tips are off by default. When enabled, KeyGuard retains the last matched profile and pause state in memory to detect changes. The brief on-screen tip includes the profile name and status and may be visible in screen recordings or screen shares. You can turn it off under **Tools → Scope**.

Gesture calibration measures button or Space presses on the focused test pad. It retains up to five durations in memory and clears them on leaving. Only confirmed timing settings persist. Library migration checks paths and platform identifiers locally. It updates selected bindings after confirmation and does not move files.

**Pause until game exit** checks process names, executable paths, Windows session and process times locally. It holds read-only process handles while monitoring matching instances. The pause and handles are temporary.

**Redacted reports** are generated on request. KeyGuard checks configured paths and queries Windows for the local signature status of its own EXE using cached information. The JSON preview contains version, settings summaries, counts, check results and error categories. It excludes user names, paths, game names, source IDs, specific shortcuts and raw error messages. Saving writes the preview to your chosen location. KeyGuard does not upload the report.

## Local storage and backups

| Location | Data and controls |
| --- | --- |
| Current user's WebView2 profile | Rules, timing, exceptions, physical input preference, profile names, available game source IDs, executable paths, exclusions, local preferences such as game tips and any explicit game auto-start choice. The page session also tracks the edited profile and startup update check. |
| Recovery data in WebView2 | Up to ten previous configurations with timestamps, a separate undo copy and, after confirmed recovery, the most recent damaged configuration for manual inspection. Clearing automatic backups in Settings removes only those history snapshots. |
| Windows registry | Up to eight custom scan folder paths in the `LibraryFolders` value under `HKCU\Software\SevenJL\KeyGuard`. Remove folders under **Tools → Games → Custom game folders**. Removing the last folder deletes the value. Game files stay intact. |
| Files you export | Full JSON backups include the protection settings, profile names, available game source IDs and potentially identifying EXE paths. Rule-only exports include only selected shortcuts and match types. Neither export includes the custom scan folder list, game tip preference or temporary pauses. A synced or shared destination may make the files available to others. |

Profile comparisons and import previews run locally. When you confirm a single-game restore from a full backup or history snapshot, KeyGuard adds or replaces that game's profile, including its executable paths. Other profiles and global settings stay unchanged. Importing a rule-only file replaces the current rule selection and match types and clears its double-tap, hold and exception lists.

## Network and third parties

The app has no account, analytics service, cloud profile sync or remote keystroke collection. Manual update checks and optional checks at startup send a request to [GitHub's latest release endpoint](https://api.github.com/repos/SevenJL/keyguard/releases/latest). Automatic checks are off by default. GitHub receives ordinary connection data such as the IP address and HTTP headers. KeyGuard sends no rules, typed text, scan results or game paths in that request. Opening a release page uses the default browser. See the [GitHub Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

KeyGuard uses Microsoft Edge WebView2 and Windows services, which may perform their own maintenance, reputation and certificate checks under the [Microsoft Privacy Statement](https://privacy.microsoft.com/privacystatement). The maintainer can use SignPath during release signing. Installed copies of KeyGuard do not send user data to SignPath. See the [SignPath Privacy Policy](https://signpath.io/privacy-policy).

## Controls and removal

Press **Ctrl + Shift + F11** or stop protection from the tray. Close KeyGuard to end the process and clear its in-memory session. Sign-in startup is off by default. Opting in writes the current executable path with `--tray` to the current user's `SevenJL.KeyGuard` Run entry. Turn it off before moving or deleting the executable. Automatic game protection requires a separate opt-in.

To uninstall, disable startup, remove any custom scan folders in KeyGuard, exit and delete its EXE. For a complete local reset, with the app closed, remove only KeyGuard's WebView2 data under `%LOCALAPPDATA%\local.keyguard.desktop\EBWebView` if using the default location, plus any backup files you exported. Clearing WebView2 alone leaves registry settings in place. If KeyGuard is already gone, check the registry paths above and remove only its `LibraryFolders` value and any remaining `SevenJL.KeyGuard` Run entry. Keep the shared WebView2 runtime. See [removal instructions](docs/usage.md#卸载与清除数据). Report privacy concerns through [SECURITY.md](SECURITY.md).

## 中文说明

本说明适用于 KeyGuard v0.7.0。

### 键盘输入

KeyGuard 在本机探测快捷键占用并立即释放成功注册的组合。开启保护后，包括等待和暂停期间，键盘钩子维护按键状态以便拦截规则、处理松开和紧急解除。扫描快照和拦截计数只在内存中维护，不保存输入文本或按键历史。

双击或长按会在内存中暂存一条待判定的组合、窗口标识和时间。长按符合条件时向 Windows 发送一次主键按下和松开。开启「仅物理输入」可停止所有配置中的模拟按键，原有长按规则仍会保留。

手动录入只在前台接收一个组合，最多 8 秒。可选的 F8 自检用于确认窗口收到一次实际按键。解除保护后可启动 30 秒演练，程序仅处理 KeyGuard 前台窗口收到的组合，显示最近一次预测结果，切出窗口即停止。演练不会安装键盘钩子或拦截按键，系统和应用仍可能执行快捷键。

### 游戏库、识别与提示

扫描游戏库时，程序读取 Steam 注册表路径、GOG 本机安装记录、Steam 与 Epic 安装清单及游戏目录下的文件信息，范围包括用户添加的自定义目录。「检查游戏路径」会检查已绑定的 EXE，只有确认本地文件缺失时才会查找替代项，网络盘、链接和无权读取的路径会跳过。检查路径时可在内存中复用最近 60 秒的扫描结果，手动扫描会刷新。程序不会启动游戏或上传游戏库。只有确认添加的游戏和选中的修复项才会写入配置。

游戏识别、全屏排除及窗口诊断会在本机处理窗口信息和程序路径。诊断在用户点击后等待下一个外部前台窗口，最多 15 秒。程序不保存前台活动日志。托盘或「工具 → 范围」中的单游戏暂停只保存在内存中，解除保护时清除。

切换游戏提示默认关闭。开启后，程序在内存中保留上一次匹配的游戏名及暂停状态，用于判断何时更新提示。屏幕提示包含配置名和保护状态，可能出现在录屏或共享画面中，可在「工具 → 范围」关闭。

手势校准仅测量测试按钮上的点击、按住或聚焦后按空格的时间。最多五次样本只保留在内存中，离开即清除。确认保存后才记录时长设置。批量迁移在本机核对路径和平台来源，确认后只改所选绑定，不移动游戏文件。

「暂停至游戏退出」在本机检查进程名、可执行文件路径、登录会话和进程时间。跟踪期间暂存匹配进程的只读句柄，不记录活动历史。

「预览报告」在本机检查配置、游戏路径和当前 EXE 的离线签名状态。报告只含版本、设置摘要、计数、检查结果和错误分类，不含用户名、路径、游戏名、平台 ID、具体按键或原始错误信息。只有主动保存时才会把预览内容写入所选文件，不会自动上传。

### 本地存储与备份

当前用户的 WebView2 本地存储保存规则、放行时长、白名单、仅物理输入选项、配置名、已有的游戏来源 ID、程序路径、排除名单、切换提示等偏好和用户明确选择的启动设置。程序另存最多 10 份带时间的历史配置和独立的上一步配置。确认恢复后，还会保留最近一份异常配置原文供核对。「清空自动备份」仅移除历史快照。

最多 8 个自定义扫描目录保存在当前用户注册表 `HKCU\Software\SevenJL\KeyGuard` 下的 `LibraryFolders` 值中。在「工具 → 游戏库 → 自定义扫描目录」逐项点击「移除」，移除最后一项会删除该值。此操作不删除游戏文件。

配置对比和导入预览均在本机进行。从自动备份或完整文件恢复单款游戏时，确认后只新增或替换该游戏及其绑定路径，其他游戏和全局设置保持不变。完整备份和异常原文可能包含用户名、私人路径及游戏来源 ID。分享文件只含选中的快捷键和匹配方式，导入会清除当前规则的双击、长按放行和白名单。两类导出均不包含自定义扫描目录列表、切换提示偏好和本轮暂停状态。请谨慎选择导出位置，共享或同步目录中的文件可能被他人访问。

### 联网与清理

启动时检查更新默认关闭。手动或主动开启自动检查时，GitHub 会收到网络连接信息，不会收到游戏路径、输入内容或规则。打开发布页使用系统浏览器。Windows 和 WebView2 自身的联网行为由微软管理。应用运行时不向 SignPath 发送用户数据。第三方隐私政策见上文。

登录启动默认关闭。启用后会写入当前用户的 `SevenJL.KeyGuard` 登录启动项，自动等待游戏需要另行开启。清除 WebView2 数据不会删除注册表中的启动项和自定义扫描目录。卸载前请关闭登录启动并移除自定义扫描目录。若已删除程序，按[卸载与清除数据](docs/usage.md#卸载与清除数据)核对和清理遗留设置。
