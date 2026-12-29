# 暖暖猫舍（CellCat）· 测试网启动向导
# 运行：pwsh .\start-cellcat.ps1
# 会依次询问是否启动：① 服务端  ② Cloudflare Tunnel  ③ 机器人
# 选中的服务各自在新窗口运行，关闭该窗口即停止对应服务。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Read-YesNo {
  param([Parameter(Mandatory = $true)][string]$Prompt)
  while ($true) {
    $answer = Read-Host "$Prompt [y/N]"
    if ($answer -match '^(y|yes|Y|YES|是)$') { return $true }
    if ([string]::IsNullOrWhiteSpace($answer) -or $answer -match '^(n|no|N|NO|否)$') { return $false }
    Write-Host '请输入 y（启动）或 n（跳过）。' -ForegroundColor Yellow
  }
}

function Start-ServiceWindow {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][string]$Exe,
    [string[]]$Arguments = @()
  )
  try {
    $proc = Start-Process -FilePath $Exe -ArgumentList $Arguments -WorkingDirectory $root -PassThru
    Write-Host "已启动${Name}（PID $($proc.Id)），运行日志请看新开的窗口。" -ForegroundColor Green
  } catch {
    Write-Host "启动${Name}失败：$($_.Exception.Message)" -ForegroundColor Red
  }
}

Write-Host '=== 暖暖猫舍 · 测试网启动向导 ===' -ForegroundColor Cyan
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  Write-Host '未找到 node，请先安装 Node.js 后重试。' -ForegroundColor Red
  exit 1
}

# 1. 服务端：node testnet/start.mjs（testnet 配置 + 数据目录，监听 0.0.0.0:5179）
if (Read-YesNo '1) 是否启动服务端（node testnet/start.mjs，端口 5179）？') {
  $listener = Get-NetTCPConnection -LocalPort 5179 -State Listen -ErrorAction SilentlyContinue
  if ($listener) {
    Write-Host '警告：端口 5179 已被占用，请先停掉旧的 serve.mjs 再启动。' -ForegroundColor Yellow
  } else {
    Start-ServiceWindow -Name '服务端' -Exe $node -Arguments @('testnet/start.mjs')
  }
}

# 2. Cloudflare quick tunnel：无需 token / 配置文件，访问 URL 在它自己的窗口里打印
if (Read-YesNo '2) 是否启动 Cloudflare Tunnel（把 5179 暴露到 trycloudflare.com）？') {
  $cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
  if (-not $cloudflared) {
    Write-Host '未找到 cloudflared，请安装后加入 PATH 再试（此步骤已跳过）。' -ForegroundColor Yellow
  } else {
    Start-ServiceWindow -Name 'Cloudflare Tunnel' -Exe $cloudflared -Arguments @('tunnel', '--url', 'http://localhost:5179')
  }
}

# 3. 机器人：默认 10 个 bot，目标 http://127.0.0.1:5179，数据目录 testnet/data
if (Read-YesNo '3) 是否启动机器人（node scripts/bots/run.mjs）？') {
  Start-ServiceWindow -Name '机器人' -Exe $node -Arguments @('scripts/bots/run.mjs')
}

Write-Host '启动向导结束。需要停止某个服务时，关闭它对应的窗口即可。' -ForegroundColor Cyan
