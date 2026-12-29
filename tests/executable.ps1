# Exercise only a known local build or a verified SignPath artifact.
param(
    [string]$Executable = 'target/release/keyguard.exe',
    [string]$Version = (Get-Content "$PSScriptRoot/../tauri.conf.json" -Raw | ConvertFrom-Json).version,
    [switch]$RequireFoundationSignature
)
. "$PSScriptRoot/../.github/scripts/windows-artifact.ps1"
$exe = (Resolve-Path -LiteralPath $Executable).Path
Assert-KeyGuardMetadata $exe $Version
if ($RequireFoundationSignature) {
    Assert-FoundationSignature (Get-AuthenticodeSignature -LiteralPath $exe)
}
if (Get-Process -Name 'KeyGuard*' -ErrorAction SilentlyContinue) {
    throw 'Close KeyGuard before running this isolated smoke test.'
}
$oldData = $env:WEBVIEW2_USER_DATA_FOLDER
$oldArgs = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$profile = (New-Item -ItemType Directory -Path (Join-Path $PSScriptRoot "../target/qa/executable-$([guid]::NewGuid())") -Force).FullName
$app = $null
try {
    $env:WEBVIEW2_USER_DATA_FOLDER = $profile
    # Chromium selects a free local port and records it in this new profile.
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=0'
    $app = Start-Process -FilePath $exe -ArgumentList '--tray' -WindowStyle Hidden -PassThru
    $portFile = Join-Path $profile 'EBWebView/DevToolsActivePort'
    for ($i = 0; $i -lt 150 -and !$app.HasExited; $i++) {
        if (Test-Path -LiteralPath $portFile) { break }
        Start-Sleep -Milliseconds 200
    }
    if ($app.HasExited -or !(Test-Path -LiteralPath $portFile)) {
        throw 'Could not open an isolated WebView2 instance.'
    }
    $port = Get-Content -LiteralPath $portFile -TotalCount 1
    if ($port -notmatch '^\d{1,5}$') { throw 'Invalid WebView2 port' }
    node "$PSScriptRoot/executable.cjs" $port $Version
    if ($LASTEXITCODE) { throw 'KeyGuard executable smoke test failed' }
} finally {
    $env:WEBVIEW2_USER_DATA_FOLDER = $oldData
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $oldArgs
    if ($app -and !$app.HasExited) {
        Stop-Process -Id $app.Id
        $null = $app.WaitForExit(5000)
    }
}
