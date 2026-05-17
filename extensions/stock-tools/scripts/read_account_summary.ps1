param(
    [string]$Out = "",
    [string]$ExePath = ""
)

$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new()
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"
$env:PYTHONWARNINGS = "ignore::SyntaxWarning"

$uvx = Get-Command uvx -ErrorAction SilentlyContinue
if (-not $uvx) {
    throw "uvx was not found."
}

$scriptPath = Join-Path $PSScriptRoot "read_account_summary.py"
if (-not $Out) {
    $Out = Join-Path $env:TEMP "ths_account_summary.json"
}

$argsList = @(
    "-q",
    "--no-progress",
    "--python", "3.12",
    "--with", "pywinauto",
    "python",
    $scriptPath,
    "--out", $Out
)

if ($ExePath) {
    $argsList += @("--exe", $ExePath)
} else {
    $proc = Get-Process xiadan -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $proc) {
        Write-Output "Cannot read THS account summary: xiadan.exe is not running. Please log in to the TongHuaShun desktop trading client first."
        exit 1
    }
    $argsList += @("--pid", [string]$proc.Id)
}

& $uvx.Source @argsList
