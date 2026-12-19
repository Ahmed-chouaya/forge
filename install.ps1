$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Invoke-Checked($program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { throw "$program failed with exit code $LASTEXITCODE" }
}
foreach ($tool in 'git.exe','node.exe','npm.cmd','cargo.exe') { Get-Command $tool | Out-Null }
Invoke-Checked node.exe @('-e','process.exit(+process.versions.node.split(".")[0] < 24 ? 1 : 0)')
Invoke-Checked npm.cmd @('ci')
Invoke-Checked npm.cmd @('ci','--prefix','src/windows')
Invoke-Checked npx.cmd @('playwright','install','--only-shell','chromium')
Invoke-Checked npm.cmd @('link')
Invoke-Checked npm.cmd @('run','app:build')
Invoke-Checked node.exe @('src/native-fence.ts','--probe')
Write-Host 'Run forge.cmd app --open to launch Forge.'
