# SignPath 发布签名配置

[Code signing policy](../CODE_SIGNING.md) · [Privacy policy](../PRIVACY.md) · [工作流](../.github/workflows/windows.yml)

## 首次启用

v0.4.1、v0.5.0、v0.5.1、v0.6.0、v0.6.2 和 v0.7.0 均为手动发布，使用维护者的临时自签名证书。对应标签保留构建与测试，跳过 SignPath 和自动发布。自 v0.6.2 起，本地签名例外通过单个仓库变量指定。其他正式标签默认走 SignPath，签名失败不会自动改用自签名。

1. 在 [SignPath Foundation](https://signpath.org/apply) 申请开源项目支持。每位维护者均须在 GitHub 和 SignPath 启用多因素认证。项目获批后，按 [GitHub 集成说明](https://docs.signpath.io/trusted-build-systems/github) 在组织中添加 GitHub.com 可信构建系统，绑定 `SevenJL/keyguard`。如需审计日志验证，仅对该仓库授权官方 GitHub App。
2. 在 SignPath 项目中创建或核对生产签名策略。使用 Foundation 提供的生产证书，每次签名需由 [SevenJL](https://github.com/SevenJL) 人工批准。限制构建来源为本项目的 GitHub 托管运行器和受信任发布标签。CI 凭据只分配提交权限。
3. 在 SignPath 中应用[制品配置 XML](../.github/signpath/artifact-configuration.xml)。GitHub 上传的是 ZIP，根目录只有 `KeyGuard-windows-x64.exe`。必填参数 `version` 为不带 v 的三段版本号。核对产品名 KeyGuard、公司名 SevenJL、产品版本及文件版本。参考[官方制品示例](https://docs.signpath.io/artifact-configuration/examples)。
4. 在仓库 Settings → Environments 创建 `signpath`，仅允许正式版标签部署。建议同时用仓库规则限制发布标签的创建、修改和删除。将下表的值放在该环境中。实际名称以 SignPath 控制台为准。

| GitHub 类型 | 名称 | 内容 |
| --- | --- | --- |
| Secret | `SIGNPATH_API_TOKEN` | 仅有提交权限的 CI 用户令牌 |
| Variable | `SIGNPATH_ORGANIZATION_ID` | 组织 ID |
| Variable | `SIGNPATH_PROJECT_SLUG` | 项目标识 |
| Variable | `SIGNPATH_SIGNING_POLICY_SLUG` | 生产签名策略标识 |
| Variable | `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG` | 上述 ZIP 制品配置标识 |

不要把 API 令牌、私钥、证书密码放进源码、普通变量、聊天或日志。工作流不需要下载私钥。若令牌泄露，应在 SignPath 撤销并更新环境 Secret。

## 配置预检

在包含当前工作流的受信任引用上打开 Actions → Windows CI → Run workflow，勾选 **Check SignPath configuration only**。仅运行预检，不编译、不向 SignPath 发送请求、不创建 Release。所选引用仍需符合 `signpath` 环境的部署限制。如果环境只允许标签，请使用已包含这份工作流的允许标签，无需放宽环境权限。

预检只确认四个变量已填写、令牌存在。输出缺失的名称，不显示值，不能验证凭据权限、基金会审批结果或证书有效性。除明确选择本地签名的标签外，推送正式标签时也会执行此项检查，构建和预检都通过后才会进入签名任务。

## 选择本地签名的单个标签

若要使用维护者的本地自签名证书，在推送前完成以下设置。

1. 在 GitHub 仓库的 Actions Variables 中将 `KEYGUARD_LOCAL_SIGNING_TAG` 设为一个完整标签，例如 `v0.7.0`。不要使用通配符。这个设置不会自动创建标签，也不会签名。
2. 将 `local-signing` 环境的可部署引用限制为受信任的正式标签。如需人工审批，在此环境中指定审核者。它不需要任何签名凭据。工作流会记录所选标签和提交，跳过 SignPath 及自动发布。
3. 等待 Windows 测试和本地签名确认任务通过。核对标签的实际提交，用本机密钥签署同一提交的已测试 EXE。核对签名证书指纹、时间戳、版本及代码内容，再运行下列命令检查已签名的应用。

```powershell
.\tests\executable.ps1 -Executable .\dist\KeyGuard-windows-x64.exe -Version 0.7.0
Get-FileHash .\dist\KeyGuard-windows-x64.exe -Algorithm SHA256
```

4. 手动发布时说明自签名的限制，附上 EXE 和 `SHA256SUMS.txt`。发布后清除 `KEYGUARD_LOCAL_SIGNING_TAG`。禁止在自动流程中将未签名文件或自签名文件作为基金会签名产物发布。

## 每次发布

普通分支、PR 和手动运行不会提交签名。主分支只上传带 `unsigned` 标记的测试构建。遵照[版本发布步骤](development.md#推送标签发布正式版)推送新的稳定标签后，检查以下事项。

1. GitHub Actions 完成 Rust 和 Edge 测试，验证资源元数据并上传唯一的 EXE。签名请求引用本次构建的制品 ID。
2. 在 SignPath 核对仓库、工作流、提交、标签、产品名及版本。确认变更经过审查后再批准，工作流最多等待 4 小时。
3. Windows 验证受信任的内嵌签名、SignPath Foundation 发布者、时间戳和版本，再用 Windows SDK SignTool 复核并计算最终文件的 SHA-256。单独的只读任务在隔离环境运行签名版 EXE，检查启动和配置恢复。发布任务只读取通过检查的制品，重新核对哈希和标签提交。只有该任务可以写入 Release。
4. 从发布页下载 EXE 和 SHA256SUMS.txt，按[签名政策](../CODE_SIGNING.md)复验。确认最新版下载地址仍然可用。

若缺少配置、请求遭拒、等待超时或验签失败，流程会停止，旧正式版继续可用。先在 SignPath 检查并取消仍待处理的旧请求，查明失败原因。修好配置后可在同一标签的 Actions 运行中重新运行失败任务，重新核对请求 ID。代码有变更时使用新提交及新标签。不要移动已发布标签或覆盖旧附件。

## 本地验证

在 Windows 上安装 Windows SDK，运行以下命令。

```powershell
cargo build --release --locked
.\tests\signing.ps1
```

测试使用模拟对象覆盖发布者、时间戳与状态判断，并对真实未签名 EXE 验证拒绝路径。不会添加信任根或提交外部签名请求。端到端生产签名需等 Foundation 批准、凭据配置和人工审核完成。
