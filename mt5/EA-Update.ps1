# Windows PowerShell 5.1. The public certificate is pinned in the release kit.
function Read-SignedCopierEA($Envelope, $Config) {
    if ($Envelope.Length -gt 8MB) { throw 'EA update exceeds the size limit.' }
    $wrapped = ConvertFrom-Json -InputObject $Envelope
    $payload = [Convert]::FromBase64String($wrapped.payload)
    $signature = [Convert]::FromBase64String($wrapped.signature)
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new(
        [Convert]::FromBase64String($Config.certificate))
    try {
        $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($certificate)
        if (!$rsa) { throw 'The release certificate has no RSA public key.' }
        try {
            if (!$rsa.VerifyData($payload, $signature, [Security.Cryptography.HashAlgorithmName]::SHA256,
                    [Security.Cryptography.RSASignaturePadding]::Pkcs1)) {
                throw 'EA update signature is invalid.'
            }
        } finally { $rsa.Dispose() }
    } finally { $certificate.Dispose() }

    $release = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($payload))
    if ($release.repository -cne $Config.repository -or $release.component -cne 'TelegramCopier.ex5' -or
        $release.version -notmatch '^[0-9]{1,4}\.[0-9]{1,4}$' -or $release.sha256 -notmatch '^[a-fA-F0-9]{64}$') {
        throw 'EA update identity or version is invalid.'
    }
    $binary = [Convert]::FromBase64String($release.binary)
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($hasher.ComputeHash($binary)).Replace('-', '') }
    finally { $hasher.Dispose() }
    if (!$binary.Length -or $hash -ne $release.sha256) { throw 'EA update hash is invalid.' }
    [pscustomobject]@{ Version = $release.version; Sha256 = $hash; Binary = $binary }
}

function Write-CopierUpdateFile([string]$Path, [byte[]]$Bytes) {
    $temporary = $Path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [IO.File]::WriteAllBytes($temporary, $Bytes)
        if ([IO.File]::Exists($Path)) { [IO.File]::Replace($temporary, $Path, [NullString]::Value) }
        else { [IO.File]::Move($temporary, $Path) }
    } finally { [IO.File]::Delete($temporary) }
}

function Install-CopierEAUpdate($Release, $Config, [string]$Destination) {
    $installedHash = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash
    $stateFile = [IO.Path]::ChangeExtension($Destination, 'versions.json')
    $versions = @($Config.bundled)
    if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
        $saved = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $stateFile -Raw)
        $versions += $saved
    }
    $installed = $versions | Where-Object Sha256 -eq $installedHash |
        Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
    if (!$installed) { throw 'The installed EA differs from the tracked release. Keeping the existing EA.' }
    if ([version]$Release.Version -le [version]$installed.version) {
        return "TelegramCopier EA $($installed.version) is up to date."
    }
    # Save both identities first, so either EX5 is recognized if the update stops midway.
    $next = @{version = $Release.Version; sha256 = $Release.Sha256}
    $state = ConvertTo-Json -InputObject @($installed, $next) -Compress
    Write-CopierUpdateFile $stateFile ([Text.Encoding]::UTF8.GetBytes($state))
    if ($installedHash -ne $Release.Sha256) { Write-CopierUpdateFile $Destination $Release.Binary }
    return "Installed TelegramCopier EA $($Release.Version)."
}

function Test-CopierTerminalRunning([string]$Executable) {
    foreach ($process in Get-Process terminal64, terminal -ErrorAction SilentlyContinue) {
        if (!$process.Path -or $process.Path -eq $Executable) { return $true }
    }
    return $false
}
