# WebView2 150+ ignores additional browser arguments in elevated hosts.
# Test the unmodified EXE as a normal desktop user on Windows CI.
# https://github.com/tauri-apps/wry/issues/1782
param(
    [string]$Executable = 'target/release/keyguard.exe',
    [string]$Version = (Get-Content "$PSScriptRoot/../../tauri.conf.json" -Raw | ConvertFrom-Json).version,
    [switch]$RequireFoundationSignature
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Use tests/executable.ps1 directly for local smoke tests.'
}
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$work = Join-Path $env:LOCALAPPDATA "KeyGuard-CI\$([guid]::NewGuid())"
$null = New-Item -ItemType Directory -Path "$work/tests", "$work/.github/scripts" -Force
# Keep the checkout permissions intact. The medium-integrity child only
# needs the smoke test, the locked Playwright installation and this EXE.
Copy-Item "$root/tests/executable.*", "$root/tests/exit-pause-real.cjs", "$root/tests/node_modules" -Destination "$work/tests" -Recurse
Copy-Item "$PSScriptRoot/windows-artifact.ps1" -Destination "$work/.github/scripts"
Copy-Item -LiteralPath $Executable -Destination "$work/KeyGuard.exe"
if ((Get-FileHash $Executable).Hash -ne (Get-FileHash "$work/KeyGuard.exe").Hash) {
    throw 'Test executable differs from the build.'
}

$zip = Join-Path $work 'gsudo.portable.zip'
Invoke-WebRequest 'https://github.com/gerardog/gsudo/releases/download/v2.6.1/gsudo.portable.zip' -OutFile $zip -MaximumRetryCount 2
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne '21130bf178d7b9891207f00bff56f05b6b363ce9cec7b2d084e45fb12ee51f44') {
    throw 'Unexpected gsudo archive checksum.'
}
Expand-Archive -LiteralPath $zip -DestinationPath "$work/tools"
$testArgs = @('-NoProfile','-NonInteractive','-File','tests/executable.ps1','-Executable','KeyGuard.exe','-Version',$Version)
if ($RequireFoundationSignature) { $testArgs += '-RequireFoundationSignature' }
Push-Location $work
try {
    & "$work/tools/x64/gsudo.exe" --direct --wait --integrity Medium pwsh.exe @testArgs
    if ($LASTEXITCODE -ne 0) { throw "WebView2 test failed ($LASTEXITCODE)." }
} finally {
    Pop-Location
}
