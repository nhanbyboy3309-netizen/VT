# Tự động cập nhật ứng dụng

Thay vì gửi file zip thủ công mỗi lần có bản mới, ứng dụng giờ có thể tự
`git pull` bản mới nhất từ GitHub và tự khởi động lại.

## 1. Cài một lần: chạy app như Windows Service

Tính năng tự cập nhật hoạt động bằng cách: app tự thoát tiến trình sau khi
pull code mới, và trông cậy vào một trình quản lý dịch vụ để khởi động lại
nó. Nếu app vẫn đang chạy trong một cửa sổ CMD mở tay, thoát tiến trình = app
tắt hẳn.

Chạy một lần (PowerShell, quyền Administrator, đứng tại thư mục gốc repo):

```powershell
.\scripts\install-service.ps1
```

Cần cài NSSM trước (https://nssm.cc/download) và đưa `nssm.exe` vào PATH.
Chi tiết và yêu cầu trước xem comment đầu file `install-service.ps1`.

Sau bước này app chạy nền như service tên `RMSVanThuPro`, tự khởi động cùng
Windows, log ghi vào `logs/service-out.log` và `logs/service-err.log`.

## 2. Bật tự động cập nhật trong app

Vào **Cấu hình → Phiên bản & Cập nhật** (chỉ Admin thấy mục này):

- **Kiểm tra cập nhật**: so sánh code đang chạy với GitHub, không thay đổi gì.
- **Cập nhật ngay**: pull bản mới nhất + cài lại dependency nếu
  `package.json` đổi + khởi động lại. Hiện trong vài giây.
- **Tự động cập nhật định kỳ**: bật để app tự kiểm tra & cập nhật theo chu
  kỳ (mặc định mỗi 6 giờ, chỉnh được).

## An toàn

- Chỉ pull khi "fast-forward" được — nếu lịch sử trên GitHub và trên máy
  chủ rẽ nhánh (ví dụ có ai từng sửa code thẳng trên máy chủ), hệ thống sẽ
  báo lỗi thay vì tự ghi đè.
- Nếu máy chủ có thay đổi chưa commit, hệ thống không tự cập nhật — phải
  kiểm tra tay.
- Thao tác này chỉ cập nhật **code** (thư mục repo). Dữ liệu thật
  (`database/`, `storage/`, file trong `.env`) nằm ngoài repo, không bị
  ảnh hưởng.
