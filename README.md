# KeyGuard · 游戏快捷键防误触

[![Windows CI](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/SevenJL/keyguard/actions/workflows/windows.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-10765b)](LICENSE)
[English](README.en.md) · [使用指南](docs/usage.md) · [参与贡献](CONTRIBUTING.md)

KeyGuard 是一款用 Rust 和 Tauri 2 编写的 Windows 桌面工具。开局前，勾选容易误按的快捷键，点击 **开启保护**，就能减少误切桌面、弹出开始菜单或关闭游戏窗口的情况。

**[下载最新版 KeyGuard · Windows x64（EXE）](https://github.com/SevenJL/keyguard/releases/latest/download/KeyGuard-windows-x64.exe)** · [版本说明](https://github.com/SevenJL/keyguard/releases/latest) · [SHA-256 校验文件](https://github.com/SevenJL/keyguard/releases/latest/download/SHA256SUMS.txt)

> [!IMPORTANT]
> 保护会影响当前桌面上的所有应用。按 **Ctrl + Shift + F11** 可紧急解除，也可以右键托盘盾牌图标，选择 **立即解除保护**。最小化会继续运行，关闭窗口会退出程序。

![KeyGuard 中文界面预览，显示四项默认选择和未开启状态](docs/preview.png)

*界面使用示例扫描数据。实际结果取决于 Windows 和正在运行的软件。*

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

1. **检查默认选择**。首次启动已勾选左右 Win、Alt + Tab、Alt + F4 和 Ctrl + Esc。每次启动时保护都处于关闭状态。
2. **按需调整**。例如，想保留切换窗口的能力，就取消勾选 Alt + Tab。可以搜索按键名或功能，也可以在「添加快捷键」中指定组合。
3. **开启保护**。点击按钮后再进入游戏。保护期间改选会立即生效，取消最后一项会自动解除。
4. **结束游戏后解除**。按紧急解除键或点击「解除保护」。下次启动会恢复上次的选择。

## 扫描结果怎么看？

| 入口 | 适合做什么 |
| --- | --- |
| 常用快捷键 | 从 24 项内置预设中选择，例如显示桌面、切换应用、截图。 |
| 扫描结果 | 查看 Windows 报告已占用的全局组合。打开或退出常驻软件后可以重新扫描。 |
| 已选择 | 核对即将拦截的规则，或取消某一项。 |

启动和重新扫描时，程序会尝试注册 1,601 个候选组合，成功后立即释放。结果可能包含系统保留项，无法据此确定占用程序。游戏内部按键、键盘固件的 Fn 功能和直接读取设备的程序可能查不到，也可能无法拦截。

## 隐私和使用边界

- 只有开启保护时才安装键盘钩子。程序在内存中维护按键状态和拦截次数，不保存输入文本或按键历史，不上传扫描结果。
- 选择保存在本机 WebView2 存储中。程序不修改系统键位映射，也不安装驱动。
- 组合按修饰键精确匹配。只拦截 Alt + Tab 时，Alt + Shift + Tab 仍然可用。
- 如果还禁用了 Win，按住已拦截的 Win 不会让 Alt + Tab 等规则失效。搜索时可调换修饰键顺序。
- 不支持按游戏进程或单独的物理键盘设置规则。请先确认游戏对第三方键盘工具的规定，尤其是带反作弊系统的游戏。

## 项目文档

- [使用指南和常见问题](docs/usage.md) · [工作原理与测试](docs/development.md)
- [贡献指南](CONTRIBUTING.md) · [安全问题反馈](SECURITY.md) · [更新记录](CHANGELOG.md)
- [报告问题或建议功能](https://github.com/SevenJL/keyguard/issues/new/choose)

## 相关开源项目

[Windows Hotkey Checker](https://github.com/heathhenley/windows_hotkey_checker) 可以探测热键占用，[Hotkey Detective](https://github.com/ITachiLab/hotkey-detective) 用于排查响应热键的进程，[PowerToys Keyboard Manager](https://github.com/microsoft/PowerToys) 提供通用键位重映射。KeyGuard 把占用扫描和临时拦截放在同一个窗口里。

## 许可证

[MIT](LICENSE) © 2026 SevenJL
