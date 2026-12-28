# Shared checks for GitHub-hosted Windows jobs. This script never signs a file.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-KeyGuardMetadata {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Version)
    $file = Get-Item -LiteralPath $Path
    $info = $file.VersionInfo
    if ($info.ProductName -cne 'KeyGuard' -or $info.CompanyName -cne 'SevenJL' -or
        $info.LegalCopyright -cne 'Copyright (c) 2026 SevenJL' -or
        $info.ProductVersion -cne $Version -or $info.FileVersion -cne $Version) {
        throw "Unexpected KeyGuard EXE metadata for version $Version"
    }
}

function Assert-FoundationSignature {
    param([Parameter(Mandatory)]$Signature)
    if ($Signature.Status -ne 'Valid' -or $Signature.SignatureType -ne 'Authenticode') {
        throw 'Expected a valid embedded Authenticode signature'
    }
    if (!$Signature.TimeStamperCertificate) { throw 'Missing trusted timestamp' }
    $publisher = $Signature.SignerCertificate.GetNameInfo(
        [Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
    if ($publisher -cne 'SignPath Foundation') { throw "Unexpected publisher: $publisher" }
}

function New-KeyGuardRelease {
    param(
        [Parameter(Mandatory)][string]$SignedDirectory,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$Destination
    )
    $name = 'KeyGuard-windows-x64.exe'
    $files = @(Get-ChildItem -LiteralPath $SignedDirectory -Force)
    if ($files.Count -ne 1 -or $files[0].Name -cne $name -or $files[0].PSIsContainer -or
        ($files[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected only the KeyGuard executable from SignPath'
    }
    $exe = $files[0].FullName
    Assert-KeyGuardMetadata -Path $exe -Version $Version
    $signature = Get-AuthenticodeSignature -LiteralPath $exe
    Assert-FoundationSignature $signature
    $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin\*\x64\signtool.exe'
    $tool = Get-Item -Path $sdk | Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
    if (!$tool) { throw 'Windows SDK SignTool is required' }
    & $tool.FullName verify /pa /all /tw /v $exe
    if ($LASTEXITCODE -ne 0) { throw 'SignTool verification failed' }

    $dist = New-Item -ItemType Directory -Path $Destination
    $out = Join-Path $dist.FullName $name
    Copy-Item -LiteralPath $exe -Destination $out
    $hash = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText((Join-Path $dist.FullName 'SHA256SUMS.txt'), "$hash  $name`n", [Text.Encoding]::ASCII)
    $notes = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../../CHANGELOG.md') -Raw -Encoding utf8
    $heading = '(?ms)^## \[' + [regex]::Escape($Version) + '\][^\n]*\n(.*?)(?=^## |\z)'
    $section = [regex]::Match($notes, $heading).Groups[1].Value.Trim()
    [IO.File]::WriteAllText((Join-Path $dist.FullName 'changes.md'), $section)
}
