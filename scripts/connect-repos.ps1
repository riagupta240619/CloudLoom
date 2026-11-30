$ErrorActionPreference = "Stop"
# Initialises the pinned upstream submodules declared in .gitmodules
# (vendors/synthosec and vendors/cloudguardian). It never adds new submodules
# or changes the pinned commits.
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (!(Test-Path ".gitmodules")) { throw "Run this script from a CloudLoom checkout." }
git submodule sync --recursive
git submodule update --init --recursive
git submodule status
Write-Host "Submodules initialised at their pinned commits."
