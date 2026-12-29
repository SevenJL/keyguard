# 开发与测试

[首页](../README.md) · [贡献指南](../CONTRIBUTING.md)

## 本地构建

项目根目录同时包含 `Cargo.toml` 和 `tauri.conf.json`。使用 Windows x64、稳定版 Rust MSVC、Visual Studio C++ 桌面开发工具、Windows SDK 和 WebView2。详见 [Tauri 环境准备](https://v2.tauri.app/start/prerequisites/)。

```powershell
rustup show active-toolchain
rustup component add rustfmt clippy
cargo run --locked
```

默认启用 `custom-protocol`，Tauri 直接嵌入 `ui/`。修改前端后需要重新构建并启动程序。若观察到旧界面，先退出正在运行的 KeyGuard 实例，单实例保护会把第二次启动转到原窗口。

## 代码结构

| 路径 | 职责 |
| --- | --- |
| [src/main.rs](../src/main.rs) | Tauri 命令、单实例判断、窗口事件与托盘菜单。 |
| [src/keys.rs](../src/keys.rs) | 校验组合、生成候选、编译规则、跟踪按下和释放。 |
| [src/games.rs](../src/games.rs) | 枚举运行中的应用、打开 EXE 选择器、校验绑定路径并识别前台窗口。 |
| [src/native.rs](../src/native.rs) | 调用 Win32 接口探测注册状态，在专用消息线程安装和卸载钩子。 |
| [src/capture.rs](../src/capture.rs) | 前台单次录入和基于规则的按键模拟。 |
| [src/gestures.rs](../src/gestures.rs)、[ui/options.js](../ui/options.js) | 放行计时、白名单、仅物理输入和前台演练。 |
| [src/tray_extra.rs](../src/tray_extra.rs)、[ui/tray-extra.js](../ui/tray-extra.js) | 本轮单款游戏暂停、托盘子菜单与游戏切换提示。 |
| [src/library.rs](../src/library.rs)、[ui/library-extra.js](../ui/library-extra.js) | 游戏库发现、目录选择和失效路径修复。 |
| [ui/features.js](../ui/features.js)、[ui/profiles.js](../ui/profiles.js) | 规则冲突、备份历史、配置差异和选择性恢复。 |
| [src/settings.rs](../src/settings.rs) | 登录启动、语言、配置导出和固定发布页入口。 |
| [ui/tools.js](../ui/tools.js)、[ui/locale.js](../ui/locale.js)、[ui/tools.css](../ui/tools.css) | 录入、统计、暂停、配置导入、版本检查、多语言和外观。 |
| [ui/studio.js](../ui/studio.js)、[ui/studio.css](../ui/studio.css)、[ui/languages.js](../ui/languages.js) | 模板、诊断、排除名单、知识库、扫描历史、放行和本地化。 |
| [ui/app.js](../ui/app.js) | 预设、搜索过滤、选择持久化、状态同步。 |
| [ui/recovery.js](../ui/recovery.js) | 旧配置读取、异常隔离、配置保存与失败回滚。 |
| [ui/index.html](../ui/index.html)、[ui/style.css](../ui/style.css) | 桌面界面、帮助和组合键选择器。 |
| [tauri.conf.json](../tauri.conf.json) | 窗口参数、静态资源和内容安全策略。 |

## 扫描和保护是两条独立路径

**扫描**。`scan` 在短生命周期线程中依次调用 [RegisterHotKey](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-registerhotkey)。每项成功后立即注销。错误码 1409 表示热键已经注册，其他注册错误计入无法判断。注销失败会中止扫描。扫描不会模拟按键。候选集排除了 F12、单独的 Win 和保留的恢复组合。

**保护**。`protect` 校验选择并生成按虚拟键码索引的位表。`mods` 使用 Alt = 1、Ctrl = 2、Shift = 4、Win = 8。每个键对应 16 种修饰键组合。每个虚拟键使用四组 16 位掩码表示精确、包含、双击和长按。另有 16 位精确白名单，只接收包含规则的额外修饰键组合。先处理紧急解除、保留组合及放行热键，再检查白名单、精确命中、可见修饰键及子集匹配。例如 Alt + Tab 使用 `key = 9`、`mods = 1`。Win 单键规则对左右 Win 都生效。

`Worker` 在专用线程安装 [WH_KEYBOARD_LL 钩子](https://learn.microsoft.com/windows/win32/winmsg/lowlevelkeyboardproc)。回调尝试读取当前规则，对已经拦截的按键同时处理长按和松开事件。长按重复不重复计数。更新规则期间若暂时获取不到读锁，会用空规则处理该次事件，避免等待界面线程。

**本轮暂停**。保护期间允许单配置原位编辑、追加和删除。重命名时沿用当前槽位，增删时按保留的配置名核对，完整导入只允许在停止状态执行。托盘菜单结构变更时更新菜单版本，单独暂停或恢复时仅改对应标签，调整时长不会重建菜单。若新增拖动排序或运行中整份导入，需要同时调整身份映射。

**停止与暂停**。`stop` 请求工作线程退出。紧急解除组合直接通知当前消息循环退出。界面在保护开启时轮询 `status`，因此托盘解除后可能稍晚才刷新显示。暂停截止时间基于工作线程的单调时钟。暂停时使用空规则，保留紧急解除和已拦截键的释放处理。统计按修饰键和虚拟键码索引，只计算首次命中。

**录入**。用户主动发起时才建立单独的短期钩子。每次事件检查窗口是否仍在前台，结束、超时或失去焦点后卸载。按键测试使用独立的 `Keyboard` 实例模拟一组按下事件。

**演练**。保护关闭时，前台 WebView2 在 30 秒内将支持的快捷键传给同一个规则模拟器。演练不申请键盘钩子，不取消原始事件。失焦或关闭时，递增请求序号，防止过期结果重新显示。

**批量迁移与复制**。[迁移](../ui/migrate.js)在预览和提交时分别检查目标，并从扫描结果推断旧绑定的来源。推断不写回配置。批量修改先写撤销副本，再通过既有保存事务更新路径。[配置复制](../ui/profiles.js)按选择投影字段，处理失效的关联规则，预览过期则拒绝确认。[手势校准](../ui/calibrate.js)只测量按钮事件，安全范围内的建议先写入表单。

**诊断与报告**。[诊断面板](../ui/diagnostics.js)将采样的 EXE 与当前作用范围比对。Rust 使用独立键盘状态模拟首次按下，读取一次放行目标但不消费。诊断报告从固定字段构建，不使用原始错误文本。签名通过 [WinVerifyTrust](https://learn.microsoft.com/windows/win32/api/wintrust/nf-wintrust-winverifytrust) 检查当前 EXE，设置 `WTD_CACHE_ONLY_URL_RETRIEVAL`，结果通过固定枚举输出。

**进程退出暂停**。[进程会话](../src/exit_pause.rs)仅跟踪本机同登录会话中绑定的可执行路径。初次查找及一组进程全部退出后读取进程快照。期间按约 300 毫秒以上间隔检查已有句柄，用创建时间区分重叠实例和重新启动。用户解除保护时清除句柄。

**游戏库**。 `src/library.rs` 在阻塞任务池读取 Steam、Epic 清单、GOG 注册信息及用户手选的本地目录，不在键盘回调或前台轮询中遍历目录。单份清单不超过 1 MiB，游戏目录向下最多四层，每款最多检查 5,000 项，单次候选搜索最多检查 150,000 项。原生任务按请求编号上报检查数量，关闭工具或启动新任务会取消旧任务，磁盘遍历串行执行。先为 Epic 显式入口保留路径，通用搜索优先访问常见可执行文件目录。安装路径必须属于本机磁盘，跳过重解析点。结果只作为候选项，最终绑定仍走完整配置校验。

**按规则放行**。全局和各游戏配置支持可选的 double_ms、hold_ms 和 whitelist。启用 no_replay 后，编译时清除长按标志，原配置中的长按规则保持不变。`src/gestures.rs` 使用键盘事件时间差及前台窗口和配置变更标记判断短按与长按。双击放行物理第二次按下。长按在松开时再次核对前台和修饰键，通过 [SendInput](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-sendinput) 发送一对主键事件。仅跳过带本次回放标记的注入事件，注入事件不参与手势。此功能没有开放通用模拟输入命令。

**放行与自检**。放行条件和单调时钟截止时间使用同一个原子值，匹配后只消费一次。主键按下放行时同步清理对应的抑制标记，确保松开也能到达目标。F8 自检只在用户点击后短时观察本窗口的非注入按下事件。自检不能持续证明钩子有效。

**全屏**。前台窗口客户区的屏幕坐标和尺寸须与所在显示器矩形一致。排除自身、桌面和任务栏窗口，复用全局规则。排除路径在配置校验时规范化，监视线程共享只读集合。关闭保护时停止定时轮询，开启保护或切换语言会唤醒线程。

**指定游戏**。开启后，前台切换事件唤醒独立线程，并保留约 120 毫秒的兜底轮询。相同窗口和进程的路径最多缓存 750 毫秒。程序复用查询缓冲区，使用有限查询权限读取可执行文件路径，按小写完整路径查找非空规则。失去焦点、目标退出、访问失败时不匹配新按键。回调在应用规则前再次核对窗口句柄和进程 ID，不在回调中查询进程路径。先前被拦截的按键仍会处理其松开事件。紧急解除会结束工作线程，前台切换无法重启它。

**自动备份**。 `keyguard.backups.v1` 在 WebView2 本地存储中保存最多十份不同的旧配置，序列化后总长不超过两百万个 UTF-16 代码单元。按固定属性顺序序列化并缓存最近一次快照列表。正常写入直接替换历史，只有超过容量上限或遇到配额错误时才尝试缩减，主配置与撤销写入不会牺牲最后一份历史。其他历史写入错误保留旧值并提示。原生更新失败时按反序恢复之前的数据，损坏配置不作为新快照。

**数据**。前端把选择编码为 `mods:key`，与模式、配置名和绑定路径一起保存在 WebView2 的 `localStorage` 中，键名为 `keyguard.config.v2`。首次使用时若找不到新配置，读取 `keyguard.selection.v1` 作为全局选择。按键状态和本轮计数只在内存中维护。修改键码支持范围时，要同步检查 Rust 的 `Chord::allowed` 和前端的 `names`、`invalid`。

**配置和联网**。`keyguard-2` 包含模式、规则、包含匹配选项、排除路径和游戏资料，仍可读取 `keyguard-1`。`keyguard-rules-1` 只分享当前规则和匹配方式。导出使用同目录临时文件，写入和同步成功后再替换目标。导入预览和手动保存均调用 `validate_config` 校验整份配置。导入先校验和预览，停止保护后才允许覆盖。用户开启登录启动时，在 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 写入 `SevenJL.KeyGuard`，值为带引号的 EXE 路径和 `--tray`。仅在本次进程首次初始化、登录项指向当前文件、参数匹配且用户另行同意指定游戏配置时自动等待游戏。手动或选择启动时检查更新后，应用向 GitHub 查询本仓库的最新正式版，比较三段数字版本号。

## 验证修改

```powershell
cargo fmt --all -- --check
cargo clippy --release --locked --all-targets -- -D warnings
cargo test --release --locked
cargo build --release --locked
```

[Windows CI](../.github/workflows/windows.yml) 还会检查前端与测试脚本的语法，并使用锁定的 Playwright Core 和无头 Edge 运行九套界面测试。可执行文件位于 `target\release\keyguard.exe`。

原生测试会短暂注册 Ctrl + Alt + Shift + F24 并验证释放，还会安装和卸载一次空规则钩子。请在空闲的 Windows 桌面运行。若该组合已被其他软件占用，可先使用 `cargo test --release --locked keys::tests` 验证纯规则逻辑，并在报告中注明跳过了原生测试。

涉及交互的变更请额外核对以下流程。

- 在保护关闭时改选规则，重启后选择仍在，保护仍关闭。
- 按 [单条规则示例](usage.md) 测试拦截、计数、紧急解除和恢复。
- 保护中取消最后一项，确认状态变回「未开启」。
- 分别验证最小化、托盘解除、关闭窗口后的行为。
- 重新扫描后，核对已选规则没有丢失。
- 核对全屏与窗口化模式、暂停倒计时和提前解除。录入时切出窗口，验证会取消录入。
- 检查备份预览、拒绝重复路径和保留快捷键。只在测试账户验证真实登录启动和移除。

自动测试覆盖规则逻辑和部分 Win32 调用，无法替代特定游戏或输入设备上的兼容性测试。

### 游戏模式回归测试

在有可见前台窗口的 Windows 桌面执行以下命令，可额外核对真实前台程序路径与窗口列表。没有交互桌面的 CI 默认跳过此项。

```powershell
cargo test --release --locked live_foreground_is_resolvable -- --ignored
```

[前端回归测试](../tests/ui.cjs) 使用本地 Edge 和模拟 Tauri 返回值，覆盖旧版选择迁移、配置保存、重复路径、前台切换提示和删除配置。运行此项需要 Node.js，应用本身无需安装 Node.js。

```powershell
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
node tests/ui.cjs
node tests/tools.cjs
node tests/studio.cjs
node tests/recovery.cjs
node tests/features.cjs
node tests/options.cjs
node tests/library-extra.cjs
node tests/profiles.cjs
node tests/tray-extra.cjs
node tests/migrate.cjs
node tests/customize.cjs
node tests/exit-pause.cjs
node tests/diagnostics.cjs
```

[工具回归测试](../tests/tools.cjs) 还覆盖扫描差异、全屏、暂停、统计、配置校验、主题和语言。[新增功能测试](../tests/studio.cjs) 覆盖延迟提交、模板与回滚、路径拒绝、自动保护授权、按游戏统计、诊断、精确搜索、放行和四语言布局。测试使用模拟的 GitHub 响应与原生接口，不更改实际登录项。

[恢复测试](../tests/recovery.cjs) 通过隔离的 Edge 会话模拟无效路径、损坏的 JSON、存储空间不足、原生更新失败和登录项读写异常。检查撤销快照、自动等待授权及最近一份异常原文是否按预期保留。

[游戏库与备份界面测试](../tests/features.cjs) 验证游戏库去重与批量添加、放行设置隔离、冲突提示、自动备份上限、预览恢复和多语言布局。另外四套回归分别覆盖前台演练与时长边界、路径修复、配置对比与单游戏恢复、托盘暂停与提示偏好。原生单元测试用临时目录构建 Steam、Epic 和 GOG 样例，用合成时间验证手势边界，不向游戏发送按键。

v0.7.0 增加了迁移、配置选择复制与校准、退出暂停和诊断报告四套回归。覆盖来源冲突、过期预览、备份失败回滚、手势样本清除、脱敏与导出内容一致性。13 套 Edge 测试均纳入 Windows CI。

### 测试编译完成的 EXE

关闭其他 KeyGuard 实例。准备好上面的 Node 依赖后，在仓库根目录执行以下命令。

```powershell
cargo build --release --locked
.\tests\signing.ps1
.\tests\executable.ps1
```

第二个脚本验证构建资源及未签名制品拒绝逻辑。最后一个脚本使用隔离的 WebView2 数据目录和临时本机调试端口，检查真实前端与 Rust 的配置迁移、白名单、单游戏恢复、重复来源校验和本轮暂停。它还会核对离线签名状态和报告，验证规则预判不会消耗放行次数。[双进程测试](../tests/exit-pause-real.cjs)在临时目录运行两个等待管道关闭的 Node 副本，分别退出，检查是否保留或恢复保护。测试只绑定虚构或临时路径，不发送按键，不写入正式用户配置。本机测试数据保留在 `target/qa`。请仅测试可信构建。

Windows CI 会检查 [WebView2 Runtime](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution) 版本。若 GitHub 托管运行器缺少运行时，工作流先验证微软引导安装程序的签名，再静默安装。此步骤只用于测试环境，KeyGuard 本身不会安装运行时。

[WebView2 在管理员权限下会忽略测试所需的调试参数](https://github.com/tauri-apps/wry/issues/1782)。托管运行器会核对 gsudo 便携包的 SHA-256，再以普通用户权限运行 EXE 测试。测试使用与构建输出哈希一致的副本，工具不会打包进应用。

签名后的文件可通过 `-Executable` 指定。基金会签名的发布制品需额外指定 `-RequireFoundationSignature`，并传入 `-Version` 和不带 v 前缀的标签版本号。工作流会在没有签名凭据的单独任务中执行这项检查，成功后才进入发布环节。

## 推送标签发布正式版

默认使用 SignPath。选择维护者本地签名时，请在推送标签前阅读[本地签名流程](signing.md#选择本地签名的单个标签)。

先完成 [SignPath 配置预检和审批准备](signing.md)，确认已启用正式签名策略。缺少凭据时，标签构建不会发布未签名版本。在包含本工作流的提交上创建并推送一个新的稳定版本标签。下面以 `v0.7.0` 为例。推送标签会触发公开发布，请先确认当前提交就是要发布的版本。

```powershell
git switch main
git pull --ff-only
git log -1 --oneline
git tag -a v0.7.0 -m "KeyGuard v0.7.0"
git push origin refs/tags/v0.7.0
```

- 仅接受 `v主版本.次版本.修订号`，每段取值为 0 到 65535，不带多余的前导零。预发布标签（如 `v0.1.1-rc.1`）、普通分支推送、PR 和手动运行不会发布正式版。
- [版本脚本](../.github/scripts/set-version.py) 仅在构建机的临时副本中同步 Cargo、锁文件和 Tauri 的版本号。仓库中的版本号不会自动提交。直接从标签源码在本地重建时，可先在独立副本内运行 `python .github/scripts/set-version.py v0.7.0`（Python 3.10+），再按上文构建。
- Windows 检查和测试通过后，流程核对 EXE 元数据并向 SignPath 提交签名。维护者审批通过后，工作流在 Windows 验证签名和时间戳，对已签名 EXE 生成 SHA-256，从 CHANGELOG.md 提取同版本章节作为发布说明。独立发布任务使用 GitHub 自带的令牌，核对提交和 SHA-256，然后将 `KeyGuard-windows-x64.exe` 和 `SHA256SUMS.txt` 附到正式 Release。
- 多个发布任务排队执行。补发较旧版本时保留当前最新版。已存在的发布不会被覆盖。若发布因网络问题中断，请检查 [Actions 日志](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml) 和 [Releases](https://github.com/SevenJL/keyguard/releases) 中是否有未完成的草稿。

发布后检查 [最新版 EXE](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe) 与 [SHA-256 文件](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)。这两个地址依赖固定文件名，发布时无需修改 README。
