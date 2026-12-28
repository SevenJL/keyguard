# 更新记录

## [0.1.1](https://github.com/SevenJL/keyguard/releases/tag/v0.1.1) · 2026-12-28 · 组合键修复

- 修复禁用 Win 后同时按住 Win 可能导致 Alt + Tab、Alt + F4 和 Ctrl + Esc 漏拦截的问题。单独指定的 Win 组合仍然匹配。
- 组合键搜索支持任意修饰键顺序。开启和解除保护时，列表提示会同步刷新。

## [0.1.0](https://github.com/SevenJL/keyguard/releases/tag/v0.1.0) · 2026-12-28 · 首个正式版本

- 提供 24 项常用快捷键预设，支持搜索、手动添加组合和本地保存选择。
- 启动时自动探测全局热键占用，也可手动刷新。
- 支持全局临时拦截、运行中改选、按次统计和托盘解除。
- 保留 Ctrl + Shift + F11 紧急解除和 Ctrl + Shift + Esc 任务管理器组合。

当前支持 Windows 桌面。界面为简体中文。扫描无法定位占用进程，保护范围覆盖当前桌面。详细说明见 [使用指南](docs/usage.md)。
