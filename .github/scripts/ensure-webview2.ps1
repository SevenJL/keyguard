# Test dependency for disposable GitHub-hosted Windows runners only.
$ErrorActionPreference = 'Stop'

function Get-KeyGuardWebViewVersion {
    $client = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    foreach ($key in "HKLM:\SOFTWARE\WOW6432Node\$client", "HKCU:\SOFTWARE\$client") {
        $pv = Get-ItemPropertyValue -LiteralPath $key -Name pv -ErrorAction SilentlyContinue
        if ($pv -and ([version]$pv -gt [version]'0.0.0.0')) { return $pv }
    }
}

$runtime = Get-KeyGuardWebViewVersion
if (!$runtime) {
    if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
        throw 'Install Microsoft Edge WebView2 Runtime before testing on a local machine.'
    }
    Write-Host 'WebView2 Runtime missing. Installing Microsoft Evergreen Runtime.'
    $setup = Join-Path $env:RUNNER_TEMP "WebView2-$([guid]::NewGuid()).exe"
    Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $setup -MaximumRetryCount 2
    $signature = Get-AuthenticodeSignature -LiteralPath $setup
    if ($signature.Status -ne 'Valid' -or
        $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -cne 'Microsoft Corporation') {
        throw 'Unexpected WebView2 bootstrapper signature.'
    }
    $installer = Start-Process -FilePath $setup -ArgumentList '/silent','/install' -WindowStyle Hidden -PassThru -Wait
    $runtime = Get-KeyGuardWebViewVersion
    if (!$runtime) { throw "WebView2 Runtime installation failed ($($installer.ExitCode))." }
}
Write-Host "WebView2 Runtime $runtime"
