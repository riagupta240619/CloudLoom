$ErrorActionPreference = "Stop"
if (!(Test-Path ".git")) { throw "Run this script from the CloudLoom repository root." }
if (!(Test-Path "synthosec")) {
  git submodule add https://github.com/riagupta240619/Synthetic-Log-generator.git synthosec
}
if (!(Test-Path "cloudguardian")) {
  git submodule add https://github.com/riagupta240619/Cloud_Gaurdian.git cloudguardian
}
git submodule update --init --recursive
Write-Host "Repositories connected. Review and commit .gitmodules and submodule pointers."
