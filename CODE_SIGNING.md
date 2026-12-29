# Code signing policy

[KeyGuard](https://github.com/SevenJL/keyguard) · [Downloads](https://github.com/SevenJL/keyguard/releases/latest) · [Privacy policy](PRIVACY.md) · [Security reporting](SECURITY.md)

**Status.** Releases through v0.4.0 are unsigned. The maintainer signed [v0.4.1](https://github.com/SevenJL/keyguard/releases/tag/v0.4.1), [v0.5.0](https://github.com/SevenJL/keyguard/releases/tag/v0.5.0), [v0.5.1](https://github.com/SevenJL/keyguard/releases/tag/v0.5.1), [v0.6.0](https://github.com/SevenJL/keyguard/releases/tag/v0.6.0), [v0.6.2](https://github.com/SevenJL/keyguard/releases/tag/v0.6.2) and [v0.7.0](https://github.com/SevenJL/keyguard/releases/tag/v0.7.0) locally using a temporary self-signed certificate. Windows does not trust it by default. SignPath Foundation did not sign these releases. These tags use Windows CI and manual publication. By default, subsequent stable tags use SignPath. The repository variable `KEYGUARD_LOCAL_SIGNING_TAG` can reserve one explicit tag for manual signing. A reserved tag runs Windows checks and skips both SignPath and automatic publication. See the [manual procedure](docs/signing.md#选择本地签名的单个标签).

## Signing provider and scope

For releases approved and signed through the Foundation program, the following attribution applies.

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

The certificate identifies SignPath Foundation. SevenJL maintains the source code and publishes KeyGuard. Only the Windows x64 executable built from this repository for a stable release tag is eligible. We do not submit third-party releases, pull request builds, forks, development snapshots or arbitrary files for signing.

## Roles and review

| Role | Responsible member | Responsibility |
| --- | --- | --- |
| Author and committer | [SevenJL](https://github.com/SevenJL) | Maintain the code, dependencies and build instructions. |
| Reviewer | [SevenJL](https://github.com/SevenJL) | Review outside contributions before merge, including CI, dependency and packaging changes. |
| Signing approver | [SevenJL](https://github.com/SevenJL) | Compare the signing request with the reviewed commit, tag, build logs and expected artifact before approving each release. |

The project has a single maintainer. Each maintainer must use multi-factor authentication on GitHub and SignPath. The CI submitter must have submission rights only. Only the human approver can authorize a production signature. We follow the [SignPath Foundation conditions](https://signpath.org/terms) and investigate reported misuse.

## Release controls

1. [Windows CI](.github/workflows/windows.yml) runs on GitHub-hosted runners. It checks a locked build, runs Rust and Edge tests, verifies the executable's metadata and uploads a single unsigned executable.
2. Only a stable release tag pushed to the upstream repository starts a signing request. The request identifies the GitHub artifact by ID. [The artifact configuration](.github/signpath/artifact-configuration.xml) restricts its name, product and version.
3. After approval the workflow checks Authenticode trust, publisher, timestamp and version, then calculates SHA-256 over the signed file. A missing configuration, rejection, timeout or failed verification prevents publication.
4. An isolated read-only Windows job verifies the signature and runs the signed executable against a temporary WebView2 profile. A separate publishing job checks the digest and tag commit. Existing releases are preserved. [Maintainer setup](docs/signing.md) describes activation and recovery.

## Verify a download

Download the EXE and checksum from the **same version** on [GitHub Releases](https://github.com/SevenJL/keyguard/releases). Run these commands in that directory.

```powershell
$file = '.\KeyGuard-windows-x64.exe'
$signature = Get-AuthenticodeSignature -LiteralPath $file
$signature | Format-List Status, SignatureType, SignerCertificate, TimeStamperCertificate
Get-FileHash -LiteralPath $file -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

For v0.4.1, v0.5.0, v0.5.1, v0.6.0, v0.6.2 and v0.7.0, expect the signer `SevenJL KeyGuard (Self-Signed)`, a DigiCert timestamp and the certificate SHA-256 fingerprint below. The chain may report an untrusted root. Do not install the certificate as a trusted root. Self-signing does not independently establish publisher identity.

```powershell
$signature.SignerCertificate.GetCertHashString('SHA256') # PowerShell 7
# 767455C809AEA8757ADD88018D3728C5E911AA1C9BF29A50892C42F5897D7AD4
```

For a release advertised as signed by the Foundation, expect `Valid`, `Authenticode`, the SignPath Foundation publisher, a timestamp and a matching hash. Stop and [report a discrepancy privately](SECURITY.md) if the details do not match. A checksum alone does not establish the publisher's identity. A valid signature does not guarantee that Windows will show no [SmartScreen warnings](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

## 中文说明

v0.4.0 及以前的版本未签名。v0.4.1、v0.5.0、v0.5.1、v0.6.0、v0.6.2 和 v0.7.0 由维护者使用自签名证书手动发布，Windows 可能提示根证书不受信任。请核对上方证书指纹、DigiCert 时间戳和发布页的 EXE 校验值，不要安装根证书来消除提示。后续采用基金会签名的版本需要维护者逐次审批。若校验值不符，请勿运行，并通过[安全反馈渠道](SECURITY.md)联系维护者。
