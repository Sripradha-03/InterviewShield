# Creates a local development CA and an HTTPS server certificate for the LAN IP.
# PowerShell 7 is required. The CA signing key is generated in memory and discarded;
# the public CA certificate is exported for trust on the PC and test device.
# The script refuses to overwrite certificate output files.
#Requires -Version 7.0
[CmdletBinding()]
param(
  [string]$LanAddress = '10.187.13.99'
)

$ErrorActionPreference = 'Stop'
$lanIp = [System.Net.IPAddress]::Parse($LanAddress)
$certDirectory = Join-Path $PSScriptRoot '..\certs'
$leafPath = Join-Path $certDirectory 'interviewshield-lan.pem'
$keyPath = Join-Path $certDirectory 'interviewshield-lan-key.pem'
$rootPath = Join-Path $certDirectory 'interviewshield-lan-root.cer'
$rootSubject = 'CN=InterviewShield LAN Development CA'

foreach ($path in @($leafPath, $keyPath, $rootPath)) {
  if (Test-Path -LiteralPath $path) { throw "Refusing to overwrite existing certificate file: $path" }
}
New-Item -ItemType Directory -Path $certDirectory -Force | Out-Null

$hash = [System.Security.Cryptography.HashAlgorithmName]::SHA256
$padding = [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
$rootKey = [System.Security.Cryptography.RSA]::Create(3072)
$rootRequest = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new($rootSubject, $rootKey, $hash, $padding)
$rootRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $true, 1, $true))
$rootRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign -bor [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::CrlSign, $true))
$rootRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($rootRequest.PublicKey, $false))
$now = [DateTimeOffset]::UtcNow
$root = $rootRequest.CreateSelfSigned($now.AddMinutes(-5), $now.AddYears(5))

$leafKey = [System.Security.Cryptography.RSA]::Create(2048)
$leafRequest = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=$LanAddress", $leafKey, $hash, $padding)
$leafRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
$leafRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment, $true))
$eku = [System.Security.Cryptography.OidCollection]::new()
$eku.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1')) | Out-Null
$leafRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku, $false))
$sans = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$sans.AddIpAddress($lanIp)
$sans.AddIpAddress([System.Net.IPAddress]::Parse('127.0.0.1'))
$sans.AddDnsName('localhost')
$leafRequest.CertificateExtensions.Add($sans.Build())
$serial = [byte[]]::new(16)
[System.Security.Cryptography.RandomNumberGenerator]::Fill($serial)
$leafIssued = $leafRequest.Create($root, $now.AddMinutes(-5), $now.AddYears(2), $serial)
$leaf = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($leafIssued, $leafKey)

$encoding = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText($leafPath, $leaf.ExportCertificatePem(), $encoding)
[System.IO.File]::WriteAllText($keyPath, $leafKey.ExportPkcs8PrivateKeyPem(), $encoding)
[System.IO.File]::WriteAllBytes($rootPath, $root.RawData)

$leaf.Dispose()
$leafIssued.Dispose()
$root.Dispose()
$rootKey.Dispose()
$leafKey.Dispose()

Write-Host "Created HTTPS certificate for $LanAddress and localhost."
Write-Host "Server certificate: $leafPath"
Write-Host "Private server key: $keyPath (keep private; ignored by Git)"
Write-Host "Public CA certificate to trust on each device: $rootPath"
Write-Host 'Install the public CA in the Windows Current User Root store and on the test phone before opening HTTPS URLs.'
