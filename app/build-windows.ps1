param([switch]$Compact)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(!(Test-Path 'stage/engines/Cadovell-CPU-win64-01.zip')){throw 'Missing verified runtime. See WINDOWS.md'}
function Invoke-BuildStep([string]$Tool,[string[]]$Arguments){
  & $Tool @Arguments
  if($LASTEXITCODE -ne 0){throw "$Tool failed with exit code $LASTEXITCODE"}
}
Invoke-BuildStep npm.cmd @('ci','--no-fund','--no-audit')
Invoke-BuildStep npm.cmd @('ci','--prefix','shell','--no-fund','--no-audit')
if(!(Test-Path shell/node_modules/electron/dist/electron.exe)){
 Invoke-BuildStep node @('shell/node_modules/electron/install.js')
}
New-Item stage/app -ItemType Directory -Force | Out-Null
Copy-Item shell/app.json stage/app/package.json
Copy-Item shell/runtime-lock.json stage/app/package-lock.json
Invoke-BuildStep npm.cmd @('ci','--prefix','stage/app','--ignore-scripts','--no-fund','--no-audit')
Invoke-BuildStep dotnet @('publish','desktop/floating/Cadovell.Floating.csproj','-c','Release','-r','win-x64','--self-contained','true','-o','stage/native')
Invoke-BuildStep node @('release-tools/notices.cjs')
Invoke-BuildStep node @('node_modules/vite/bin/vite.js','build')
Invoke-BuildStep node @('shell/prepare.cjs')
# Pin the Windows x64 DirectML runtime at build time. No end-user download.
$wheel=Join-Path $PSScriptRoot 'stage/onnxruntime-directml.zip'
$hash='f2ecb68b7b7b259d2ef3112ae760149f9b5a1e7c0fbb73d539da6250a648a614'
if(!(Test-Path $wheel)){
 Invoke-WebRequest -Uri 'https://files.pythonhosted.org/packages/88/ea/33814eb0ec96775eda4c1d30b0d86e91d7d2cd0d84c66d3915aef0e06fa3/onnxruntime_directml-1.24.4-cp312-cp312-win_amd64.whl' -OutFile $wheel
}
if((Get-FileHash $wheel).Hash -ne $hash){throw 'DirectML wheel checksum mismatch'}
Expand-Archive -LiteralPath $wheel -DestinationPath stage/directml -Force

if($Compact){
 Invoke-BuildStep node @('release-tools/compact-engine.cjs')
 Invoke-BuildStep node @('shell/package.cjs','--compact')
}else{
 Invoke-BuildStep node @('shell/package.cjs')
}

