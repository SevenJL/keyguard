param([string]$Executable = 'target/release/keyguard.exe')
. "$PSScriptRoot/../.github/scripts/windows-artifact.ps1"
$version = (Get-Content "$PSScriptRoot/../tauri.conf.json" -Raw | ConvertFrom-Json).version
Assert-KeyGuardMetadata $Executable $version

function Assert-Rejected([scriptblock]$Check, [string]$Expected) {
    try { & $Check } catch {
        if ($_.Exception.Message -notlike "*$Expected*") { throw }
        return
    }
    throw "Expected failure: $Expected"
}

# Unit fixtures exercise the decision logic only. Production reads the signature
# from disk and independently runs Windows SDK SignTool.
$cert = [pscustomobject]@{ Owner = 'SignPath Foundation' }
$cert | Add-Member ScriptMethod GetNameInfo { $this.Owner }
$sig = [pscustomobject]@{
    Status = 'Valid'; SignatureType = 'Authenticode'
    TimeStamperCertificate = $true; SignerCertificate = $cert
}
Assert-FoundationSignature $sig
$cert.Owner = 'Unrelated publisher'
Assert-Rejected { Assert-FoundationSignature $sig } 'Unexpected publisher'
$sig.TimeStamperCertificate = $null
Assert-Rejected { Assert-FoundationSignature $sig } 'timestamp'
$sig.Status = 'HashMismatch'
Assert-Rejected { Assert-FoundationSignature $sig } 'valid embedded'
Assert-Rejected { Assert-KeyGuardMetadata $Executable '0.0.0.invalid' } 'metadata'

$base = Join-Path ([IO.Path]::GetTempPath()) ("keyguard-signing-" + [guid]::NewGuid())
$inputDir = New-Item -ItemType Directory -Path (Join-Path $base 'signed')
$out = Join-Path $base 'dist'
$testExe = Join-Path $inputDir.FullName 'KeyGuard-windows-x64.exe'
try {
    Assert-Rejected { New-KeyGuardRelease $inputDir.FullName $version $out } 'Expected only'
    Copy-Item -LiteralPath $Executable -Destination $testExe
    Assert-Rejected { New-KeyGuardRelease $inputDir.FullName $version $out } 'valid embedded'
    if (Test-Path -LiteralPath $out) { throw 'Unsigned executable reached release output' }
    $extra = New-Item -ItemType File -Path (Join-Path $inputDir.FullName 'extra.txt')
    Assert-Rejected { New-KeyGuardRelease $inputDir.FullName $version $out } 'Expected only'
    Write-Host 'Signing checks passed, including rejection of a real unsigned build.'
} finally {
    if (Test-Path -LiteralPath $testExe) { Remove-Item -LiteralPath $testExe }
    $extraFile = Join-Path $inputDir.FullName 'extra.txt'
    if (Test-Path -LiteralPath $extraFile) { Remove-Item -LiteralPath $extraFile }
    [IO.Directory]::Delete($inputDir.FullName)
    [IO.Directory]::Delete($base)
}
