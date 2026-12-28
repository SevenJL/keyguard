# KeyGuard · 游戏快捷键防误触

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-10765b)](LICENSE)
[English](README.en.md) · [使用指南](docs/usage.md) · [参与贡献](CONTRIBUTING.md)

KeyGuard 是一款用 Rust 和 Tauri 2 编写的 Windows 快捷键防误触工具。可以为每款游戏设置不同的快捷键规则。开启「指定游戏」保护后，切回游戏自动应用对应规则，切到其他应用自动暂停。

**[下载最新版 KeyGuard · Windows x64（EXE）](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [版本说明](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 校验文件](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

> [!IMPORTANT]
> 按 **Ctrl + Shift + F11** 或选择托盘菜单「立即解除保护」可停止所有模式的保护。即使正在倒计时暂停，解除后也必须手动重新开启。

| 保护范围 | 何时生效 | 使用的规则 |
| --- | --- | --- |
| 全局 | 当前桌面所有应用 | 全局规则 |
| 指定游戏 | 已绑定的程序在前台时 | 每款游戏的独立配置 |
| 全屏 | 前台窗口的内容区恰好覆盖一块显示器时，包括全屏视频和浏览器 | 全局规则 |

![KeyGuard 指定游戏模式，正在等待已配置的游戏切到前台](docs/preview.png)

*预览使用示例配置和扫描数据。实际结果取决于 Windows 和正在运行的软件。*

## v0.3.0 新功能

- **查冲突**。打开或关闭常驻软件后重新扫描，查看新增、已释放和未变化的组合。可隐藏 Win 组合，只看已选项或未知功能。
- **先试再用**。点击「按键测试」，手动选择或录入一个组合，查看当前编辑的规则会拦截还是放行。模拟测试不会向游戏发送按键。
- **临时切屏**。暂停 10、30 或 60 秒，到时自动恢复。点「统计」可查看本轮各条规则的拦截次数。
- **管理配置**。在「设置」中导入或导出 JSON，选择简体中文或 English，切换浅色、深色或跟随系统。登录启动到托盘和启动时检查更新均默认关闭。

## 获取和运行

在 Windows x64 上，下载 [KeyGuard-windows-x64.exe](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe) 后直接运行，无需登录 GitHub 或解压。若系统缺少 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)，请先安装。

此版本未经代码签名。可在下载目录中运行 `Get-FileHash .\KeyGuard-windows-x64.exe -Algorithm SHA256`，将结果与[发布页](https://github.com/SevenJL/keyguard/releases/latest)上的 SHA-256 值比对。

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

1. **选择范围**。默认使用全局模式，预选左右 Win、Alt + Tab、Alt + F4 和 Ctrl + Esc。升级时保留旧版的全局选择。每次启动保护都处于关闭状态。
2. **绑定游戏**。点击「添加游戏」，从运行中的窗口选择游戏主程序，或浏览本地 EXE 文件。新配置复制全局规则，之后独立保存。可以为同一游戏绑定多个程序。
3. **设置规则**。例如给竞技游戏勾选 Alt + Tab，给需要切屏查攻略的游戏取消该项。「编辑配置」只切换编辑对象，所有非空配置都会参与识别。
4. **开启保护**。进入已配置的游戏后，托盘提示会显示当前配置名。切出游戏会进入「等待游戏」。最小化继续运行，关闭窗口即退出。切换保护模式后请手动重新开启。

## 扫描结果怎么看？

| 入口 | 适合做什么 |
| --- | --- |
| 常用快捷键 | 从 24 项内置预设中选择，例如显示桌面、切换应用、截图。 |
| 扫描结果 | 查看 Windows 报告已占用的全局组合。打开或退出常驻软件后可以重新扫描。 |
| 已选择 | 核对即将拦截的规则，或取消某一项。 |

启动和重新扫描时，程序会尝试注册 1,601 个候选组合，成功后立即释放。结果可能包含系统保留项，无法据此确定占用程序。游戏内部按键、键盘固件的 Fn 功能和直接读取设备的程序可能查不到，也可能无法拦截。

## 隐私和使用边界

- 保护期间和主动录入时使用键盘钩子。录入仅在 KeyGuard 位于前台时接收一个组合，最多 8 秒。程序不保存输入文本或按键历史，不上传扫描结果。
- 导出的 JSON 包含游戏名和完整路径，可能暴露用户名。请勿公开原始备份。检查更新会访问 GitHub，仅提示版本，由你决定是否下载。
- 配置名称、绑定的 EXE 路径和规则保存在本机 WebView2 存储中。程序不保存前台应用历史，不修改系统键位映射，也不安装驱动。
- 组合按修饰键精确匹配。只拦截 Alt + Tab 时，Alt + Shift + Tab 仍然可用。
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
