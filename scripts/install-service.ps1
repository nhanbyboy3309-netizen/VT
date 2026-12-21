# Cài RMS / Văn Thư Pro chạy nền như một Windows Service, dùng NSSM.
#
# Vì sao cần bước này: tính năng "Tự động cập nhật" trong Cấu hình (và nút
# "Cập nhật ngay") hoạt động bằng cách git pull rồi tự thoát tiến trình
# Node — nếu app vẫn đang chạy thủ công trong một cửa sổ CMD, thoát tiến
# trình nghĩa là app tắt luôn, không có gì khởi động lại nó. Chạy như một
# Windows Service (qua NSSM) giải quyết việc này: NSSM luôn tự khởi động
# lại tiến trình khi nó thoát, nên "thoát để áp dụng code mới" tự động biến
# thành "khởi động lại với code mới".
#
# Cách dùng (PowerShell với quyền Administrator, đứng tại thư mục gốc repo):
#   .\scripts\install-service.ps1
#
# Yêu cầu trước:
#   - Đã cài Node.js (node, npm trong PATH)
#   - Đã tải NSSM (https://nssm.cc/download), giải nén, đưa nssm.exe vào
#     PATH (hoặc sửa biến $nssm bên dưới trỏ thẳng tới file .exe)
#   - Đã chạy `npm install` trong thư mục repo ít nhất một lần
#   - File .env đã cấu hình đúng (PORT, VITE_BASE_PATH, DB_PATH, STORAGE_PATH)

param(
  [string]$ServiceName = "RMSVanThuPro",
  [string]$Nssm = "nssm"
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue)
if (-not $npmCmd) { $npmCmd = (Get-Command npm -ErrorAction SilentlyContinue) }
if (-not $npmCmd) { throw "Không tìm thấy npm trong PATH. Cài Node.js trước." }

Write-Host "Thư mục repo: $repoRoot"
Write-Host "Tạo service '$ServiceName' chạy: npm run dev"

& $Nssm install $ServiceName $npmCmd.Source
& $Nssm set $ServiceName AppParameters "run dev"
& $Nssm set $ServiceName AppDirectory $repoRoot
& $Nssm set $ServiceName AppStdout (Join-Path $repoRoot "logs\service-out.log")
& $Nssm set $ServiceName AppStderr (Join-Path $repoRoot "logs\service-err.log")
& $Nssm set $ServiceName AppRotateFiles 1
& $Nssm set $ServiceName AppRotateBytes 10485760
& $Nssm set $ServiceName Start SERVICE_AUTO_START
# Luôn khởi động lại khi tiến trình thoát (kể cả thoát "sạch" mã 0), kể cả
# trường hợp tự cập nhật của app gọi process.exit(0).
& $Nssm set $ServiceName AppExit Default Restart
& $Nssm set $ServiceName AppRestartDelay 2000
# Service Windows chạy bằng tài khoản LocalSystem, đã có đủ quyền bind cổng
# 80 — không cần mở CMD "Run as Administrator" nữa.

New-Item -ItemType Directory -Force -Path (Join-Path $repoRoot "logs") | Out-Null

& $Nssm start $ServiceName

Write-Host ""
Write-Host "Xong. Service '$ServiceName' đã chạy nền."
Write-Host "Xem log: $repoRoot\logs\service-out.log"
Write-Host "Dừng/khởi động lại tay (nếu cần): nssm stop $ServiceName / nssm restart $ServiceName"
Write-Host "Gỡ service: nssm remove $ServiceName confirm"
