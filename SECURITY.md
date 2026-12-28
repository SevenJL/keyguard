# 安全问题反馈 · Security

如果 KeyGuard 在关闭保护后仍拦截按键、意外保存输入内容，或存在其他可能影响用户安全和隐私的问题，请通过 [GitHub 私密漏洞报告](https://github.com/SevenJL/keyguard/security/advisories/new) 联系维护者。请勿在公开 Issue 或 PR 中披露敏感细节。

请提供受影响的版本或提交号、Windows 版本、最小复现步骤、可观察到的影响及临时恢复方法。请使用虚构数据，不要附上密码、实际输入记录、访问令牌或含个人路径的配置备份。若有临时恢复需求，请先退出程序，必要时通过任务管理器结束 `KeyGuard-windows-x64.exe`。

普通的快捷键冲突、功能建议和兼容性反馈可走 [公开 Issue](https://github.com/SevenJL/keyguard/issues/new/choose)。

## English

Please [report vulnerabilities privately](https://github.com/SevenJL/keyguard/security/advisories/new). Include the affected version or commit, Windows version, minimal reproduction steps, impact and any workaround. Use synthetic data and omit secrets, typing history and backups containing private paths. For immediate recovery, exit the app or end `KeyGuard-windows-x64.exe` in Task Manager.


## Release integrity

See the [Code signing policy](CODE_SIGNING.md) and [Privacy policy](PRIVACY.md). If a release marked as signed fails verification, stop using it and report the tag, asset name, computed SHA-256 and verification status privately. Never attach API tokens, signing credentials, user profiles or private backup files.
