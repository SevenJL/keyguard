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

## [v0.5.1](https://github.com/SevenJL/keyguard/releases/tag/v0.5.1) 放行、游戏识别与备份修复

- **快捷键放行**　同时拦截 Win 和 Win+D 时，指定放行 Win+D 不再单独传出 D。两次短按之间插入无关修饰键会取消双击。
- **冲突排查**　「工具 → 放行与冲突」按主键归类，显示实际命中的规则。按键测试会提示放行热键的优先级，诊断页会显示长按发送失败的次数。
- **游戏库**　优先搜索 Steam 常见程序目录，分别识别同一目录下的 Epic 游戏。扫描时可查看进度、取消任务和了解漏检原因。
- **配置恢复**　自动备份写入失败时保留已有历史并提示。导入前可预览规则、路径和放行方式的变化。搜索支持「双击放行」「长按放行」「包含匹配」和「精确匹配」。

升级时退出旧版后替换 EXE 即可，原有配置会保留。若更改了程序路径，请在「设置」中检查登录启动项。详见[更新记录](CHANGELOG.md)。

## [v0.5.0](https://github.com/SevenJL/keyguard/releases/tag/v0.5.0) 游戏库、按键放行和自动备份

| 想做什么 | 在哪里设置 |
| --- | --- |
| 一次添加多款游戏 | 「工具 → 游戏库」扫描 Steam 和 Epic 本地安装清单，核对 EXE 后勾选添加。 |
| 偶尔需要 Alt + Tab | 在「工具 → 放行与冲突」为这条规则选择「双击放行」。短按松开后 400 毫秒内再按一次。 |
| 长按 Win 打开开始菜单 | 给 Win 选择「长按放行」。按住至少 800 毫秒，松开时触发一次。 |
| 找出相互影响的规则 | 在同一页查看包含匹配重叠、单独拦截 Win 的影响、放行键优先级和本机占用提示。 |
| 恢复误改的配置 | 「设置 → 自动备份」最多保留最近 10 份不同的旧配置。解除保护后预览并确认恢复。 |

双击、长按按配置和规则分别启用，升级后默认保持原拦截方式。长按通过 Windows 发送一次主键按下和松开，部分游戏可能忽略。详见[操作指南](docs/usage.md#按规则放行与冲突分析)。

## [v0.4.1](https://github.com/SevenJL/keyguard/releases/tag/v0.4.1) 配置恢复与后台优化

遇到配置异常，点击「恢复配置」即可预览可用游戏或导入完整备份。只有确认后才会替换原配置，并在本机保留最近一份异常原文。详见[恢复步骤](docs/usage.md#配置异常时如何恢复)。关闭保护后停止定时轮询，开启全屏保护时复用排除路径缓存。

## v0.4.0 新功能

- **按住 Shift 也能防误关**。在「已选择」把 Alt + F4 切换为「包含匹配」。按键测试会分别说明 Win 和主键是否被拦截。
- **临时切出去一次**。点击「放行一次」，或从托盘允许下一次命中，10 秒内有效。设置中可选 Ctrl + Shift + F9 或 F10 触发。也可暂停 10、30 或 60 秒。
- **按游戏管理规则**。在「工具」套用 FPS、MOBA、单机游戏等模板，或从已有配置复制。合并或替换前可查看差异，支持批量应用、单独停用以及按游戏查看统计。
- **排查识别问题**。通过「工具 → 诊断」检查下一个窗口，核对游戏主程序、路径、全屏条件和规则。按 F8 可以验证当前钩子是否响应。
- **找出快捷键冲突**。在「扫描结果 → 对比历史」固定基准，打开常驻软件后重新扫描。知识库提供常见功能说明，支持精确搜索。
- **恢复与分享**。设置中可撤销上一次修改、导入旧版 JSON，或仅分享当前规则。支持简体中文、繁體中文、English、日本語，以及深浅主题和跟随系统。

登录启动、登录后自动等待指定游戏、放行热键和启动时检查更新均默认关闭。旧规则继续精确匹配。[查看操作示例与限制](docs/usage.md)

## 获取和运行

在 Windows x64 上，下载 [KeyGuard-windows-x64.exe](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe) 后直接运行，无需登录 GitHub 或解压。若系统缺少 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)，请先安装。

**v0.5.1 使用维护者的临时自签名证书和 DigiCert 时间戳，Windows 仍可能提示未知发布者。** 此版本未使用 SignPath Foundation 证书。请勿为了消除提示而安装信任根。按[验签步骤](CODE_SIGNING.md)核对签名和时间戳，并在下载目录中运行 `Get-FileHash .\KeyGuard-windows-x64.exe -Algorithm SHA256`，将结果与[发布页](https://github.com/SevenJL/keyguard/releases/latest)上的 SHA-256 值比对。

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
- 完整备份 JSON 包含游戏名和完整路径，可能暴露用户名。请勿公开原始备份。检查更新会访问 GitHub，仅提示版本，由你决定是否下载。
- 配置名称、绑定的 EXE 路径和规则保存在本机 WebView2 存储中。程序不保存前台应用历史，不修改系统键位映射，也不安装驱动。
- 默认精确匹配 Alt + Tab 时，Alt + Shift + Tab 仍可用。切换到包含匹配后两者均受保护。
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
