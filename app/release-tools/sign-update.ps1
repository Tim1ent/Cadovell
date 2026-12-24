param([string]$Assets,[string]$KeyPath="$env:LOCALAPPDATA\Cadovell-Publisher\update-key.dpapi",[switch]$Init,[string]$SourceRepo)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$public=Join-Path $root 'shell/update-public.json'
$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
$rsa=[Security.Cryptography.RSA]::Create(3072)
try {
 if($Init){
   if((Test-Path $KeyPath) -or (Test-Path $public)){throw 'Key already exists. Do not replace the public key of an installed version.'}
   $null=New-Item -ItemType Directory -Path (Split-Path $KeyPath) -Force
   [IO.File]::WriteAllBytes($KeyPath,[Security.Cryptography.ProtectedData]::Protect($rsa.ExportPkcs8PrivateKey(),$null,$scope))
   @{spki=[Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo())} | ConvertTo-Json | Set-Content -Encoding utf8 $public
   return
 }
 if(!$Assets){throw 'Provide the folder containing Cadovell-Full-x64.exe'}
 $read=0
 $rsa.ImportPkcs8PrivateKey([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($KeyPath),$null,$scope),[ref]$read)
 if([Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo()) -cne (Get-Content $public -Raw|ConvertFrom-Json).spki){throw 'Signing key mismatch'}
 $cfg=Get-Content "$root/release.json" -Raw | ConvertFrom-Json
 $version=(Get-Content "$root/shell/app.json" -Raw | ConvertFrom-Json).version
 if($cfg.tag -cne "v$version"){throw 'Version mismatch'}
 if($SourceRepo){
   if($SourceRepo -notmatch '^[a-zA-Z0-9][a-zA-Z0-9-]*/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$'){throw 'Invalid repository'}
   $payload=[ordered]@{type='github-releases';product='com.cadovell.player';repo=$SourceRepo} | ConvertTo-Json -Compress
   $dest='cadovell-source.json'
 }else{
 $dest='cadovell-update.json'
 $file=Get-Item -LiteralPath (Join-Path $Assets 'Cadovell-Full-x64.exe')
 $payload=[ordered]@{product='com.cadovell.player';platform='win32-x64';version=$version;size=$file.Length;sha256=(Get-FileHash -LiteralPath $file.FullName).Hash.ToLowerInvariant()} | ConvertTo-Json -Compress
 }
 $old=$null
 $prior=Join-Path $Assets $dest
 if(!$SourceRepo -and (Test-Path -LiteralPath $prior)){
   $old=Get-Content -LiteralPath $prior -Raw | ConvertFrom-Json
   $previous=$old.payload | ConvertFrom-Json
   if($previous.version -eq $version -and $previous.sha256 -ne ($payload | ConvertFrom-Json).sha256){
     throw 'This version already has a different signed package. Increment the version first.'
   }
 }
 $bytes=[Text.Encoding]::UTF8.GetBytes($payload)
 if(!$SourceRepo -and $old -and $old.payload -ceq $payload -and
    $rsa.VerifyData($bytes,[Convert]::FromBase64String($old.signature),[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pss)){
    Write-Host 'Reusing verified signature'
 } else {
 $sig=$rsa.SignData($bytes,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pss)
 @{payload=$payload;signature=[Convert]::ToBase64String($sig)} | ConvertTo-Json | Set-Content (Join-Path $Assets $dest) -Encoding utf8
 }
} finally { $rsa.Dispose() }


# Only the publisher's explicitly configured production directory triggers deployment.
if (!$SourceRepo -and (Get-Command git -ErrorAction SilentlyContinue)) {
  $production=git -C $root config --local --get cadovell.releaseDir 2>$null
  if ($production -and (Test-Path -LiteralPath $production) -and
      ((Resolve-Path -LiteralPath $Assets).Path -eq (Resolve-Path -LiteralPath $production).Path)) {
    node "$PSScriptRoot/publish-local.cjs" (Resolve-Path -LiteralPath $Assets).Path
    if ($LASTEXITCODE) { throw 'Release incomplete. Verify output and retry the same signed package.' }
  }
}
