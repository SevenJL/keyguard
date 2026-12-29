# Exercise only a known local build or a verified SignPath artifact.
param(
    [string]$Executable = 'target/release/keyguard.exe',
    [string]$Version = (Get-Content "$PSScriptRoot/../tauri.conf.json" -Raw | ConvertFrom-Json).version,
    [switch]$RequireFoundationSignature
)
. "$PSScriptRoot/../.github/scripts/windows-artifact.ps1"
$exe = (Resolve-Path -LiteralPath $Executable).Path
Assert-KeyGuardMetadata $exe $Version
$signature = Get-AuthenticodeSignature -LiteralPath $exe
if ($RequireFoundationSignature) { Assert-FoundationSignature $signature }
$expected = switch ($signature.Status) {
    'NotSigned' { 'unsigned' }
    'Valid' { 'trusted' }
    default {
        if ($signature.StatusMessage -eq [ComponentModel.Win32Exception]::new(0x800B0109).Message) {
            'untrusted_root'
        } else { throw 'Unexpected signature status for the tested executable.' }
    }
}
if (Get-Process -Name 'KeyGuard*' -ErrorAction SilentlyContinue) {
    throw 'Close KeyGuard before running this isolated smoke test.'
}
$oldData = $env:WEBVIEW2_USER_DATA_FOLDER
$oldArgs = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$profiles = if ($env:RUNNER_ENVIRONMENT -eq 'github-hosted') {
    Join-Path $env:LOCALAPPDATA 'KeyGuard-CI'
} else {
    Join-Path $PSScriptRoot '../target/qa'
}
$profile = (New-Item -ItemType Directory -Path (Join-Path $profiles "executable-$([guid]::NewGuid())") -Force).FullName
$app = $null
try {
    $env:WEBVIEW2_USER_DATA_FOLDER = $profile
    # Chromium selects a free local port and records it in this new profile.
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=0'
    $app = Start-Process -FilePath $exe -ArgumentList '--tray' -WindowStyle Hidden -PassThru
    $port = $null
    for ($i = 0; $i -lt 300 -and !$app.HasExited; $i++) {
        $portFile = Get-ChildItem -LiteralPath $profile -Filter DevToolsActivePort -File -Recurse -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($portFile) {
            $port = Get-Content -LiteralPath $portFile.FullName -TotalCount 1 -ErrorAction SilentlyContinue
            if ($port -match '^\d{1,5}$') { break }
        }
        Start-Sleep -Milliseconds 200
    }
    if ($app.HasExited) { throw "KeyGuard closed before WebView2 started (exit $($app.ExitCode))." }
    if ($port -notmatch '^\d{1,5}$') {
        $created = Test-Path -LiteralPath (Join-Path $profile 'EBWebView')
        $app.Refresh()
        throw "WebView2 startup timed out. Profile created: $created. Window: $($app.MainWindowTitle)"
    }
    node "$PSScriptRoot/executable.cjs" $port $Version $expected
    if ($LASTEXITCODE) { throw 'KeyGuard executable smoke test failed' }
} finally {
    $env:WEBVIEW2_USER_DATA_FOLDER = $oldData
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $oldArgs
    if ($app -and !$app.HasExited) {
        Stop-Process -Id $app.Id
        $null = $app.WaitForExit(5000)
    }
}
