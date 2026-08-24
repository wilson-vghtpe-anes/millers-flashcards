# 重新從 flashcard_database\*.pptx 產生閃卡題庫。
#   .\update.ps1            只重建題庫
#   .\update.ps1 -Preview   重建後開瀏覽器預覽（本機）
#   .\update.ps1 -Deploy    重建後推上 GitHub Pages
[CmdletBinding()]
param(
    [switch] $Preview,
    [switch] $Deploy
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Get-PythonCommand {
    foreach ($candidate in 'python', 'py') {
        $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
        if ($cmd) { return $cmd.Source }
    }
    throw "找不到 Python。請先安裝 Python 3，並確認可以在命令列執行 python。"
}

$python = Get-PythonCommand

Write-Host ''
Write-Host '[1/2] 讀取 flashcard_database 裡的簡報...' -ForegroundColor Cyan
& $python -X utf8 (Join-Path $root 'build.py')
if ($LASTEXITCODE -ne 0) { throw "題庫重建失敗（結束代碼 $LASTEXITCODE）。" }

if ($Deploy) {
    Write-Host ''
    Write-Host '[2/2] 推上 GitHub Pages...' -ForegroundColor Cyan
    if (-not (Test-Path (Join-Path $root '.git'))) {
        throw "這個資料夾還沒有 git repo，請先完成一次 GitHub Pages 設定。"
    }
    git add -A
    $pending = git status --porcelain
    if ([string]::IsNullOrWhiteSpace($pending)) {
        Write-Host '題庫沒有變動，不需要重新部署。' -ForegroundColor Yellow
    }
    else {
        git commit -m ("更新題庫 {0}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm'))
        git push
        Write-Host '已部署，網站約一分鐘後更新。' -ForegroundColor Green
    }
}
elseif ($Preview) {
    Write-Host ''
    Write-Host '[2/2] 啟動本機預覽（關掉這個視窗就會停止）' -ForegroundColor Cyan
    Write-Host '      http://localhost:8000' -ForegroundColor Green
    Start-Process 'http://localhost:8000'
    & $python -m http.server 8000 --directory (Join-Path $root 'docs')
}
else {
    Write-Host ''
    Write-Host '題庫已更新。' -ForegroundColor Green
    Write-Host '預覽：.\update.ps1 -Preview   部署：.\update.ps1 -Deploy' -ForegroundColor DarkGray
}
