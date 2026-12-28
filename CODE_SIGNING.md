# Code signing policy

[KeyGuard](https://github.com/SevenJL/keyguard) · [Downloads](https://github.com/SevenJL/keyguard/releases/latest) · [Privacy policy](PRIVACY.md) · [Security reporting](SECURITY.md)

**Status.** KeyGuard releases through v0.4.0 are unsigned. We have prepared the SignPath integration. No Foundation certificate or signed release is claimed for these versions. Check the release notes and the downloaded file for each later release.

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
4. A separate job checks the digest and tag commit before publishing. Existing releases are preserved. [Maintainer setup](docs/signing.md) describes activation and recovery.

## Verify a download

Download the EXE and checksum from the **same version** on [GitHub Releases](https://github.com/SevenJL/keyguard/releases). Run these commands in that directory.

```powershell
$file = '.\KeyGuard-windows-x64.exe'
$signature = Get-AuthenticodeSignature -LiteralPath $file
$signature | Format-List Status, SignatureType, SignerCertificate, TimeStamperCertificate
Get-FileHash -LiteralPath $file -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

For a release advertised as signed by the Foundation, expect `Valid`, `Authenticode`, the SignPath Foundation publisher, a timestamp and a matching hash. Stop and [report a discrepancy privately](SECURITY.md). A checksum alone does not establish the publisher's identity. A valid signature does not guarantee that Windows will show no [SmartScreen warnings](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

## 中文说明

v0.4.0 及以前的版本未签名。后续采用基金会签名的版本需要维护者逐次审批。请在同一版本的发布页下载 EXE 和校验文件，核对数字签名、时间戳与 SHA-256。若标为已签名的文件未通过验证，请勿运行，并通过[安全反馈渠道](SECURITY.md)联系维护者。
