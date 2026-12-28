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
| [ui/app.js](../ui/app.js) | 预设、搜索过滤、选择持久化、状态同步。 |
| [ui/index.html](../ui/index.html)、[ui/style.css](../ui/style.css) | 桌面界面、帮助和组合键选择器。 |
| [tauri.conf.json](../tauri.conf.json) | 窗口参数、静态资源和内容安全策略。 |

## 扫描和保护是两条独立路径

**扫描**。`scan` 在短生命周期线程中依次调用 [RegisterHotKey](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-registerhotkey)。每项成功后立即注销。错误码 1409 表示热键已经注册，其他注册错误计入无法判断。注销失败会中止扫描。扫描不会模拟按键。候选集排除了 F12、单独的 Win 和保留的恢复组合。

**保护**。`protect` 校验选择并生成按虚拟键码索引的位表。`mods` 使用 Alt = 1、Ctrl = 2、Shift = 4、Win = 8。每个键对应 16 种修饰键组合。例如 Alt + Tab 使用 `key = 9`、`mods = 1`。Win 单键规则对左右 Win 都生效。

`Worker` 在专用线程安装 [WH_KEYBOARD_LL 钩子](https://learn.microsoft.com/windows/win32/winmsg/lowlevelkeyboardproc)。回调尝试读取当前规则，对已经拦截的按键同时处理长按和松开事件。长按重复不重复计数。更新规则期间若暂时获取不到读锁，会用空规则处理该次事件，避免等待界面线程。

**停止**。`stop` 请求工作线程退出。紧急解除组合直接通知当前消息循环退出。界面在保护开启时轮询 `status`，因此托盘解除后可能稍晚才刷新显示。

**指定游戏**。开启后，独立线程约每 120 毫秒获取前台窗口和进程，使用有限查询权限读取可执行文件路径，按小写完整路径查找非空规则。失去焦点、目标退出、访问失败时不匹配新按键。回调在应用规则前再次核对窗口句柄和进程 ID，不在回调中查询进程路径。先前被拦截的按键仍会处理其松开事件。紧急解除会结束工作线程，前台切换无法重启它。

**数据**。前端把选择编码为 `mods:key`，与模式、配置名和绑定路径一起保存在 WebView2 的 `localStorage` 中，键名为 `keyguard.config.v2`。首次使用时若找不到新配置，读取 `keyguard.selection.v1` 作为全局选择。按键状态和本轮计数只在内存中维护。修改键码支持范围时，要同步检查 Rust 的 `Chord::allowed` 和前端的 `names`、`invalid`。

## 验证修改

```powershell
cargo fmt --all -- --check
cargo clippy --release --locked --all-targets -- -D warnings
cargo test --release --locked
cargo build --release --locked
```

可选的 `node --check ui/app.js` 只检查 JavaScript 语法。自动构建使用 [Windows CI](../.github/workflows/windows.yml)，可执行文件位于 `target\release\keyguard.exe`。

原生测试会短暂注册 Ctrl + Alt + Shift + F24 并验证释放，还会安装和卸载一次空规则钩子。请在空闲的 Windows 桌面运行。若该组合已被其他软件占用，可先使用 `cargo test --release --locked keys::tests` 验证纯规则逻辑，并在报告中注明跳过了原生测试。

涉及交互的变更请额外核对以下流程。

- 在保护关闭时改选规则，重启后选择仍在，保护仍关闭。
- 按 [单条规则示例](usage.md) 测试拦截、计数、紧急解除和恢复。
- 保护中取消最后一项，确认状态变回「未开启」。
- 分别验证最小化、托盘解除、关闭窗口后的行为。
- 重新扫描后，核对已选规则没有丢失。

自动测试覆盖规则逻辑和部分 Win32 调用，无法替代特定游戏或输入设备上的兼容性测试。

### 游戏模式回归测试

在有可见前台窗口的 Windows 桌面执行以下命令，可额外核对真实前台程序路径与窗口列表。没有交互桌面的 CI 默认跳过此项。

```powershell
cargo test --release --locked live_foreground_is_resolvable -- --ignored
```

[前端回归测试](../tests/ui.cjs) 使用本地 Edge 和模拟 Tauri 返回值，覆盖旧版选择迁移、配置保存、重复路径、前台切换提示和删除配置。运行此项需要 Node.js，应用本身无需安装 Node.js。

```powershell
npm install --prefix target/qa --ignore-scripts playwright-core@1.66.1
$env:NODE_PATH = "$PWD\target\qa\node_modules"
node tests/ui.cjs
```

## 推送标签发布正式版

在包含本工作流的提交上创建并推送一个新的稳定版本标签。下面以 `v0.2.1` 为例。推送标签会触发公开发布，请先确认当前提交就是要发布的版本。

```powershell
git switch main
git pull --ff-only
git log -1 --oneline
git tag -a v0.2.1 -m "KeyGuard v0.2.1"
git push origin refs/tags/v0.2.1
```

- 仅接受 `v主版本.次版本.修订号`，每段取值为 0 到 65535，不带多余的前导零。预发布标签（如 `v0.1.1-rc.1`）、普通分支推送、PR 和手动运行不会发布正式版。
- [版本脚本](../.github/scripts/set-version.py) 仅在构建机的临时副本中同步 Cargo、锁文件和 Tauri 的版本号。仓库中的版本号不会自动提交。直接从标签源码在本地重建时，可先在独立副本内运行 `python .github/scripts/set-version.py v0.2.1`（Python 3.10+），再按上文构建。
- Windows 检查和测试通过后，流程核对 EXE 版本并打包。独立发布任务使用 GitHub 自带的令牌，核对提交和 SHA-256，然后将 `KeyGuard-windows-x64.exe` 和 `SHA256SUMS.txt` 附到正式 Release。
- 多个发布任务排队执行。补发较旧版本时保留当前最新版。已存在的发布不会被覆盖。若发布因网络问题中断，请检查 [Actions 日志](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml) 和 [Releases](https://github.com/SevenJL/keyguard/releases) 中是否有未完成的草稿。

发布后检查 [最新版 EXE](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe) 与 [SHA-256 文件](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)。这两个地址依赖固定文件名，发布时无需修改 README。
