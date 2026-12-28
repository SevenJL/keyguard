# 参与 KeyGuard

欢迎使用中文或英文提交 [Issue](https://github.com/SevenJL/keyguard/issues/new/choose) 和 Pull Request。涉及敏感信息或安全风险时请使用 [私密报告渠道](SECURITY.md)。

## 报告问题

先搜索已有 Issue。请提供 Windows 版本、KeyGuard 版本或提交号、待测组合、保护状态、复现步骤以及预期和实际结果。若只在特定软件里发生，请说明普通桌面程序中是否能复现。提交截图前请遮挡个人信息。

## 提交代码或文档

1. Fork 仓库，从最新 `main` 创建分支。每个 PR 聚焦一个问题。
2. 按 [开发说明](docs/development.md) 构建并验证修改。规则变更请补充覆盖按下、重复、释放和紧急解除的测试。
3. 不要在键盘回调里执行磁盘写入、网络请求或等待界面线程。不要记录用户的按键历史。
4. 如修改用户可见行为，请同步更新 [中文首页](README.md)、[英文首页](README.en.md) 和相关帮助。界面变更可附去除个人信息的截图。
5. 在 PR 中说明动机、行为变化、已跑的检查和尚未验证的场景。只提交相关源码、测试、资源和文档。

项目使用 [MIT 许可证](LICENSE)。请确保贡献内容有权按该许可证分发，并保留第三方材料所需的署名和许可说明。

## English

Issues and pull requests are welcome in English or Chinese. Include the Windows version, app version, shortcut and reproduction steps. For code changes, run the checks in the [development guide](docs/development.md) and list anything you could not test. Keep raw input out of logs. Report vulnerabilities [privately](SECURITY.md).
