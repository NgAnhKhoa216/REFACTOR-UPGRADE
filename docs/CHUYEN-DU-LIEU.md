# Chuyển dữ liệu từ bản HTML cũ

Bản HTML lưu dữ liệu trong bộ nhớ của trang, nên cần thêm nút **Xuất dữ liệu** vào bản HTML trước.

## Bước 1: Thêm nút xuất vào bản HTML

Dùng file có sẵn `legacy/Theo dõi TT_Bill (có nút xuất dữ liệu).html` (tạo từ bản gốc, chỉ thêm 1 nút và đoạn code xuất; công thức và giao diện không đổi). Thay nội dung trang HTML đang dùng bằng file này.

Tự tạo lại từ file HTML khác:

```bash
node legacy/add-export-button.cjs "Theo dõi TT_Bill.html" "Theo dõi TT_Bill (có nút xuất dữ liệu).html"
```

## Bước 2: Xuất

1. Mở trang HTML (bản đã có nút), chờ số liệu tải xong.
2. Bấm **Xuất dữ liệu** ở góc trên.
3. Trình duyệt tải về `tt-bill-export-YYYY-MM-DD.json`. Nếu không tải được, khung hiện ra có nút **Sao chép**: dán vào Notepad, lưu với tên `tt-bill-export.json` (Save as type: All files).

File chứa toàn bộ cấu hình, ca, số liệu, và **kết quả do công thức của bản HTML tính** cho từng tháng.

## Bước 3: Nhập vào phần mềm mới

1. Mở phần mềm mới (database còn trống, chưa nhập số liệu).
2. **Sao lưu & Phục hồi > Chuyển dữ liệu từ bản HTML > Chọn file JSON...**
3. Phần mềm kiểm tra trước, chưa ghi gì: số nhân viên, ca, dòng số liệu, các tháng, cảnh báo.
4. Bấm nhập. Phần mềm:
   - Tự sao lưu trước khi nhập.
   - Nhập trong một giao dịch.
   - Tính lại từng tháng bằng công thức mới và **so với kết quả bản HTML**. Lệch bất kỳ số nào thì hủy toàn bộ, không ghi gì.
   - Ghi nhận file đã nhập để không nhập trùng.

Trường "Đánh giá" (`dg`) cũ được giữ ở cột "ĐG chưa phân loại (cũ)", không chia vào App CRM/Zalo/QR.

Phần mềm cũng nhận nội dung localStorage `tt-bill-local-v1` của bản HTML (khi bản HTML chạy ở chế độ lưu trên máy), nhưng dạng này không có kết quả để đối chiếu.
