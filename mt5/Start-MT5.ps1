[CmdletBinding()]
param([string]$DataFolder)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'EA-Update.ps1')

if (!$DataFolder) {
    $settings = Join-Path $PSScriptRoot 'launch.local.json'
    if (!(Test-Path -LiteralPath $settings -PathType Leaf)) { throw 'Run Setup MT5.cmd first.' }
    $DataFolder = (Get-Content -LiteralPath $settings -Raw | ConvertFrom-Json).dataFolder
}
$data = (Get-Item -LiteralPath $DataFolder).FullName
$destination = Join-Path $data 'MQL5\Experts\TelegramCopier.ex5'
if (!(Test-Path -LiteralPath $destination -PathType Leaf)) { throw 'Run Setup MT5.cmd for this terminal first.' }

$terminal = Join-Path $data 'terminal64.exe'
$portable = Test-Path -LiteralPath $terminal -PathType Leaf
if (!$portable) {
    $origin = (Get-Content -LiteralPath (Join-Path $data 'origin.txt') -Raw).Trim()
    $terminal = Join-Path $origin 'terminal64.exe'
}
if (!(Test-Path -LiteralPath $terminal -PathType Leaf)) { throw 'Could not locate terminal64.exe for this MT5 data folder.' }

$launcherLock = [Threading.Mutex]::new($false, 'Local\TelegramCopierMt5Launch')
$ownsLock = $false
try {
    try { $ownsLock = $launcherLock.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $ownsLock = $true }
    if (!$ownsLock) {
        Write-Output 'A Telegram Copier MT5 launch is already in progress.'
        return
    }
    if (Test-CopierTerminalRunning $terminal) {
        Write-Output 'This MT5 terminal is already running. The EA update check will run on the next launch.'
        return
    }

    try {
        $configFile = Join-Path $PSScriptRoot 'ea-update.json'
        if (Test-Path -LiteralPath $configFile -PathType Leaf) {
            $config = Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json
            if ($config.repository -notmatch '^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$') {
                throw 'Invalid release repository in EA updater configuration.'
            }
            $url = "https://github.com/$($config.repository)/releases/latest/download/telegram-copier-mt5-update.json"
            $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 8
            $body = $response.Content
            if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
            $release = Read-SignedCopierEA -Envelope $body -Config $config
            if (Test-CopierTerminalRunning $terminal) {
                Write-Output 'MT5 started during the check. The EA update will be retried at the next launch.'
                return
            }
            Write-Output (Install-CopierEAUpdate -Release $release -Config $config -Destination $destination)
        } else {
            Write-Output 'This local kit has no GitHub update configuration. Starting the installed EA.'
        }
    } catch {
        Write-Warning "EA update skipped. Keeping the installed EA. $($_.Exception.Message)"
    }
    if (Test-CopierTerminalRunning $terminal) { return }
    if ($portable) { Start-Process -FilePath $terminal -ArgumentList '/portable' }
    else { Start-Process -FilePath $terminal }
} finally {
    if ($ownsLock) { $launcherLock.ReleaseMutex() }
    $launcherLock.Dispose()
}
