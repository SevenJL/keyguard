# KeyGuard · 游戏快捷键防误触

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-10765b)](LICENSE)
[English](README.en.md) · [使用指南](docs/usage.md) · [参与贡献](CONTRIBUTING.md)

KeyGuard 是一款用 Rust 和 Tauri 2 编写的 Windows 快捷键防误触工具。可以为每款游戏设置不同的快捷键规则。开启「指定游戏」保护后，切回游戏自动应用对应规则，切到其他应用自动暂停。

**[下载最新版 KeyGuard · Windows x64（EXE）](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [版本说明](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 校验文件](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

[Code signing policy](CODE_SIGNING.md) · [隐私政策](PRIVACY.md) · [卸载与清除数据](docs/usage.md#卸载与清除数据)

> [!IMPORTANT]
> 按 **Ctrl + Shift + F11** 或选择托盘菜单「立即解除保护」可停止所有模式的保护。即使正在倒计时暂停，解除后也必须手动重新开启。

| 保护范围 | 何时生效 | 使用的规则 |
| --- | --- | --- |
| 全局 | 当前桌面所有应用 | 全局规则 |
| 指定游戏 | 已启用的绑定程序在前台时，可额外要求全屏 | 每款游戏的独立配置 |
| 全屏 | 前台窗口的内容区恰好覆盖一块显示器时，可排除浏览器等程序 | 全局规则 |

![KeyGuard 指定游戏模式，正在等待已配置的游戏切到前台](docs/preview.png)

*预览使用示例配置和扫描数据。实际结果取决于 Windows 和正在运行的软件。*

## [v0.7.0](https://github.com/SevenJL/keyguard/releases/tag/v0.7.0) 游戏诊断与配置管理

| 想做什么 | 操作 |
| --- | --- |
| [查明某个组合为什么被拦截](docs/usage.md#排查游戏未生效) | 「工具 → 诊断」检测游戏窗口，再点选组合。查看实际匹配的配置、暂停原因、命中规则或白名单。预判不会发送按键或消耗放行次数。 |
| [游戏库换盘后批量改路径](docs/usage.md#批量迁移游戏路径) | 「工具 → 游戏库 → 批量迁移游戏路径」选择旧、新目录，预览冲突后只改勾选项。保留撤销副本，游戏文件留在原处。 |
| [只复制需要的设置](docs/usage.md#选择要复制的配置项) | 「工具 → 规则模板 → 配置对比」分别选择规则、匹配、放行、白名单和两种时长。保留目标的名称、路径、来源和启停状态。 |
| [校准双击或长按](docs/usage.md#手势校准) | 「工具 → 放行与冲突 → 放行时长与白名单」用测试按钮测量，核对建议后再点「保存时长」。 |
| [只暂停到游戏退出](docs/usage.md#暂停至游戏退出) | 在指定游戏运行时打开「工具 → 范围」。切出游戏不解除暂停，关联的本次进程全部退出后恢复。 |
| [导出脱敏报告](docs/usage.md#导出脱敏诊断报告) | 「工具 → 诊断 → 预览报告」先检查内容，再保存 JSON。报告不含用户名、路径、游戏名或具体按键。 |

[完整更新记录](CHANGELOG.md) · [下载 v0.7.0](https://github.com/SevenJL/keyguard/releases/download/v0.7.0/KeyGuard-windows-x64.exe)

## 游戏管理与按键放行

| 想做什么 | 在哪里设置 |
| --- | --- |
| 批量添加游戏 | 「工具 → 游戏库」可扫描 Steam、Epic、GOG，也可自行选择最多 8 个本地游戏目录。核对 EXE 后勾选添加。 |
| 搬家或重装后找回游戏 | 点击「检查游戏路径」，按来源、文件名和游戏名查看候选，或手动选择新 EXE。只替换勾选并确认的路径。 |
| 看看某个组合会不会被拦截 | 解除保护后打开「按键测试 → 演练 30 秒」。仅在当前窗口显示最近一个组合的预计结果，切出窗口即结束。 |
| 放行一个例外 | 在「已选择」将 Alt + Tab 设为包含匹配。到「工具 → 放行与冲突 → 放行时长与白名单」单独允许 Alt + Shift + Tab。 |
| 调整双击和长按手感 | 在同一页为每条规则选择放行方式。各游戏及全局可独立设置双击间隔 200–800 毫秒、长按时长 400–2000 毫秒。 |
| 停用模拟输入 | 勾选「设置 → 仅物理输入」。所有长按规则改为始终拦截，保留原设定，双击和放行一次仍可用。 |
| 比较或找回一款游戏的配置 | 「工具 → 规则模板 → 配置对比」查看差异。「设置 → 预览备份」或导入完整备份后，可只恢复选中的游戏。 |
| 只暂停一款游戏 | 在托盘菜单「本轮暂停游戏」中暂停或恢复，解除保护后重置。「工具 → 范围」可开启游戏切换提示，默认关闭。 |

> [!WARNING]
> 演练时系统快捷键仍会执行，部分组合可能被 Windows 抢先处理。测试 Alt + F4 等操作时，请在界面中手动选键并点击「测试规则」。

升级前退出旧版，替换 EXE 即可沿用原配置。旧配置默认双击间隔 400 毫秒、长按时长 800 毫秒。移动 EXE 后请在「设置」中检查登录启动项。[查看完整更新记录](CHANGELOG.md)

## 常用操作

- 在「已选择」切换精确与包含匹配，在「工具 → 放行与冲突」查看规则重叠及优先级。长按放行会在松开时通过 Windows 发送一对主键事件，部分游戏可能忽略。
- 选择「放行一次」可在 10 秒内临时允许下一条命中或指定规则。也可暂停全部保护 10、30 或 60 秒。
- 使用规则模板批量修改游戏。自动备份最多保留 10 份不同的历史配置。完整备份包含游戏路径，公开分享建议选择「分享当前规则」。
- 在「工具 → 诊断」核对游戏前台进程，或按 F8 验证按键钩子。配置异常时可[预览和恢复可用数据](docs/usage.md#配置异常时如何恢复)。
- 界面支持简体中文、繁體中文、English、日本語，以及深浅主题和跟随系统。登录启动、自动等待游戏、放行热键和启动时检查更新均默认关闭。

## 获取和运行

在 Windows x64 上，下载 [KeyGuard-windows-x64.exe](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe) 后直接运行，无需登录 GitHub 或解压。若系统缺少 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)，请先安装。

**v0.7.0 使用维护者的临时自签名证书和 DigiCert 时间戳，Windows 仍可能提示未知发布者。** 此版本未使用 SignPath Foundation 证书。请勿为了消除提示而安装信任根。按[验签步骤](CODE_SIGNING.md)核对签名和时间戳，并在下载目录中运行 `Get-FileHash .\KeyGuard-windows-x64.exe -Algorithm SHA256`，将结果与[发布页](https://github.com/SevenJL/keyguard/releases/latest)上的 SHA-256 值比对。

## 从源码构建

安装 [Rust MSVC 工具链](https://rustup.rs/) 和 [Visual Studio C++ 生成工具](https://visualstudio.microsoft.com/visual-cpp-build-tools/)，勾选「使用 C++ 的桌面开发」及 Windows SDK。在 PowerShell 里执行以下命令。

```powershell
git clone https://github.com/SevenJL/keyguard.git
cd keyguard
cargo build --release --locked
.\target\release\keyguard.exe
```

前端随程序一起编译，无需安装 Node.js 或 Tauri CLI。详细环境要求见 [Tauri Windows 开发准备](https://v2.tauri.app/start/prerequisites/)。

## 第一次使用

1. **选择范围**。默认使用全局模式，预选左右 Win、Alt + Tab、Alt + F4 和 Ctrl + Esc。升级时保留旧版的全局选择。手动启动时保护默认关闭。
2. **绑定游戏**。点击「添加游戏」，从运行中的窗口选择游戏主程序，或浏览本地 EXE 文件。新配置复制全局规则，之后独立保存。可以为同一游戏绑定多个程序。
3. **设置规则**。例如给竞技游戏勾选 Alt + Tab，给需要切屏查攻略的游戏取消该项。「编辑配置」只切换编辑对象，已启用且有规则的配置都会参与识别。
4. **开启保护**。进入已配置的游戏后，托盘提示会显示当前配置名。切出游戏会进入「等待游戏」。最小化继续运行，关闭窗口即退出。切换保护模式后请手动重新开启。

## 扫描结果怎么看？

| 入口 | 适合做什么 |
| --- | --- |
| 常用快捷键 | 从 24 项内置预设中选择，例如显示桌面、切换应用、截图。 |
| 知识库 | 搜索 Windows 和常见应用的快捷键示例，功能因系统和应用而异。 |
| 扫描结果 | 查看 Windows 报告已占用的全局组合。打开或退出常驻软件后可以重新扫描。 |
| 已选择 | 核对规则，按行切换精确或包含匹配，取消勾选即可移除。 |

启动和重新扫描时，程序会尝试注册 1,601 个候选组合，成功后立即释放。结果可能包含系统保留项，无法据此确定占用程序。游戏内部按键、键盘固件的 Fn 功能和直接读取设备的程序可能查不到，也可能无法拦截。

## 隐私和使用边界

- 保护期间和主动录入时使用键盘钩子。录入仅在 KeyGuard 位于前台时接收一个组合，最多 8 秒。程序不保存输入文本或按键历史，不上传扫描结果。
- 自定义扫描目录仅保存在本机注册表中。完整备份 JSON 包含游戏名、来源标识和完整路径，可能暴露用户名。请勿公开原始备份。检查更新会访问 GitHub，仅提示版本，由你决定是否下载。
- 配置名称、绑定的 EXE 路径和规则保存在本机 WebView2 存储中。程序不保存前台应用历史，不修改系统键位映射，也不安装驱动。
- 默认精确匹配 Alt + Tab 时，Alt + Shift + Tab 仍可用。改为包含匹配且未添加白名单时，两者均受保护。
- 如果还禁用了 Win，按住已拦截的 Win 不会让 Alt + Tab 等规则失效。搜索时可调换修饰键顺序。
- 自动识别按已绑定的完整程序路径匹配。无法读取路径时暂停，无法区分同一 EXE 启动的不同游戏或不同物理键盘。请先确认游戏对第三方键盘工具的规定。

## 项目文档

- [使用指南和常见问题](docs/usage.md) · [工作原理与测试](docs/development.md)
- [贡献指南](CONTRIBUTING.md) · [安全问题反馈](SECURITY.md) · [更新记录](CHANGELOG.md)
- [报告问题或建议功能](https://github.com/SevenJL/keyguard/issues/new/choose)

## 相关开源项目

[Windows Hotkey Checker](https://github.com/heathhenley/windows_hotkey_checker) 可以探测热键占用，[Hotkey Detective](https://github.com/ITachiLab/hotkey-detective) 用于排查响应热键的进程，[PowerToys Keyboard Manager](https://github.com/microsoft/PowerToys) 提供通用键位重映射。KeyGuard 把占用扫描和临时拦截放在同一个窗口里。

## 许可证

[MIT](LICENSE) © 2026 SevenJL
