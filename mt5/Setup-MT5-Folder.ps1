[CmdletBinding()]
param(
    [string]$DataFolder
)

$ErrorActionPreference = 'Stop'
if (!$DataFolder) {
    $DataFolder = Read-Host 'In MT5, select File > Open Data Folder. Copy the path from File Explorer and paste it here'
}
if ([string]::IsNullOrWhiteSpace($DataFolder)) {
    throw 'Enter the path to the MT5 data folder.'
}
$source = Join-Path $PSScriptRoot 'TelegramCopier.ex5'
if (!(Test-Path -LiteralPath $source -PathType Leaf)) {
    throw 'Extract the complete Telegram Copier ZIP before running setup.'
}
$data = (Get-Item -LiteralPath $DataFolder.Trim().Trim('"')).FullName
$experts = Join-Path $data 'MQL5\Experts'
if (!(Test-Path -LiteralPath $experts -PathType Container)) {
    throw 'Use the folder MT5 opens from File > Open Data Folder.'
}

$files = Join-Path $data 'MQL5\Files'
$bridge = Join-Path $files 'TelegramGoldCopier'
$documents = [Environment]::GetFolderPath('MyDocuments')
if (!$documents -or !(Test-Path -LiteralPath $documents -PathType Container)) {
    throw 'Windows could not locate Documents.'
}

# Keep each terminal's receiver separate even when several terminals are installed.
$hasher = [Security.Cryptography.SHA256]::Create()
try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($data.TrimEnd('\').ToUpperInvariant())
    $suffix = [BitConverter]::ToString($hasher.ComputeHash($bytes)).Replace('-', '').Substring(0, 8)
} finally {
    $hasher.Dispose()
}
$target = Join-Path $documents "Telegram Trades - $suffix"
$existing = Get-Item -LiteralPath $bridge -Force -ErrorAction SilentlyContinue

if ($existing) {
    if ($existing.LinkType -ne 'Junction') {
        throw "MT5 already has a folder at $bridge. Leave it intact and move its data to the new Documents bridge with the EA detached."
    }
    $linkedTarget = [string]($existing.Target | Select-Object -First 1)
    if ($linkedTarget.TrimEnd('\') -ne $target.TrimEnd('\') -or
        !(Test-Path -LiteralPath $target -PathType Container)) {
        throw "The existing junction does not point to $target."
    }
} else {
    if (Test-Path -LiteralPath $target) {
        throw "The proposed browser folder already exists at $target. Setup left it untouched."
    }
    [IO.Directory]::CreateDirectory($files) | Out-Null
    [IO.Directory]::CreateDirectory($target) | Out-Null
    New-Item -ItemType Junction -Path $bridge -Target $target | Out-Null
}

$destination = Join-Path $experts 'TelegramCopier.ex5'
if (!(Test-Path -LiteralPath $destination)) {
    Copy-Item -LiteralPath $source -Destination $destination
} elseif ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $destination).Hash) {
    Write-Warning "A different TelegramCopier.ex5 already exists at $destination. Compare it with the new build before replacing it."
}
@{dataFolder = $data} | ConvertTo-Json -Compress |
    Set-Content -LiteralPath (Join-Path $PSScriptRoot 'launch.local.json') -Encoding UTF8
Write-Output "Brave folder: $target"
Write-Output 'In MT5, refresh Expert Advisors and attach TelegramCopier to a chart. Set GoldSymbol if the chart uses a different symbol. Select the Brave folder after receiver.tsv appears there.'
Write-Output 'Use Start MT5.cmd for automatic EA update checks when reopening this terminal.'
