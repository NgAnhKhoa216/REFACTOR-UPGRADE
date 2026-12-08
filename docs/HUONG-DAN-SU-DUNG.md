# Hướng dẫn sử dụng

## 1. Cài đặt

1. Tải file `TheoDoiTTBill_x.y.z_x64-setup.exe` ở trang Releases của repo.
2. Chạy file, bấm Next đến khi xong. Không cần quyền Administrator.
3. Mở "TheoDoiTTBill" từ Start menu.

Lần đầu mở, phần mềm yêu cầu tạo tài khoản quản lý (tên + PIN 4–12 chữ số). Giữ PIN cẩn thận. Tên chi nhánh sửa ở **Cài đặt**.

Nếu đang dùng bản HTML cũ, chuyển dữ liệu theo [CHUYEN-DU-LIEU.md](CHUYEN-DU-LIEU.md) trước khi nhập số liệu mới.

## 2. Quyền nhân viên và quản lý

- Mặc định phần mềm ở **Chế độ nhân viên**: mở ca, nhập số liệu, kết ca, xem dashboard và báo cáo.
- Thao tác cần quyền quản lý sẽ hỏi PIN: giao target, sửa cài đặt, thêm/sửa/ngừng nhân viên, mở lại ca đã kết, phục hồi dữ liệu.
- Sau 15 phút không thao tác, phần mềm tự khóa lại quyền quản lý. Có thể khóa ngay bằng nút ở góc dưới thanh bên.

## 3. Nhập số liệu hằng ngày

Mục **Nhập số liệu**:

1. Chọn **Ngày làm việc** (mặc định hôm nay) và **Người nhập liệu**.
2. Nếu ca chưa mở, bấm **Mở ca**.
3. Nhập trực tiếp trên bảng: Số bill, TT xin được, ĐG App CRM, ĐG Zalo, ĐG QR, Bill BH không TT và Lý do.
   - Enter hoặc ↓ xuống dòng, Tab sang ô bên cạnh.
   - Số liệu tự lưu sau khi gõ. Biểu tượng cuối dòng cho biết đã lưu hay đang lưu.
   - Không nhận số âm. Bill BH không TT không được lớn hơn số bill; có bill BH thì nên ghi lý do.
4. Ở thẻ **Quầy lễ tân (quầy bù)**, nhập TT và đánh giá (App CRM, Zalo, QR) xin được tại quầy. Các số này cộng vào tổng chi nhánh, không tính cho nhân viên nào.
5. Các thẻ tổng hợp phía trên cập nhật ngay: tỷ lệ TT/Bill, tỷ lệ đánh giá, số nhân viên chưa nhập, chưa đạt.
6. Cuối ngày bấm **Kết ca**. Phần mềm liệt kê nhân viên chưa nhập, số liệu bất thường để kiểm tra lại. Sau khi kết, số liệu bị khóa; chỉ quản lý mở lại được (mục **Quản lý ca**, ghi lý do).

Cột "Tỷ lệ TT" và "Trạng thái" cho biết nhân viên đạt target chưa và còn cần bao nhiêu TT.

## 4. Dashboard

Chọn **Xem theo** tháng, ngày, hoặc khoảng ngày; chọn một nhân viên hoặc toàn chi nhánh.

- **Cảnh báo**: nhân viên chưa đạt target, nhân viên hôm nay chưa nhập, bill BH bất thường.
- **Thẻ KPI**: tổng bill, TT, tỷ lệ, đánh giá theo nguồn, tiền phạt tạm tính.
- **Biểu đồ**: tỷ lệ TT theo ngày, số bill, đánh giá theo nguồn, so sánh nhân viên, tiến độ lũy kế.
- **Bảng xếp hạng**: bấm tiêu đề cột để sắp xếp.

Mọi số liệu lấy từ database, không có số mẫu.

## 5. Bảng tỷ lệ

Bảng theo tháng giống bản HTML: mỗi nhân viên có Bill/TT/% từng ngày, dòng tổng và tiền phạt. Chuyển giữa TT, Đánh giá tổng, App CRM, Zalo, QR. Phía dưới là danh sách bill BH không lấy TT.

**Thông báo phạt**: bấm nút **Thông báo phạt** ở góc trên. Phần mềm soạn sẵn nội dung: từng nhân viên bị phạt (tỷ lệ, Target, số % thiếu, tiền phạt), tổng tiền phạt và những người đạt Target. Có thể sửa nội dung, rồi bấm **Sao chép** và dán vào nhóm Messenger.

## 6. Quản lý nhân viên và target

Mục **Quản lý nhân viên** (cần PIN):

- Chọn **Tháng giao Target**, sửa ô target từng người, bấm **Lưu Target**. Target áp dụng từ tháng đó trở đi, không đổi số liệu các tháng trước. "(kế thừa)" nghĩa là tháng này dùng target của tháng gần nhất trước đó.
- **Thêm nhân viên**: tên, ghi chú, target bắt đầu.
- Nhân viên nghỉ việc: bấm **Ngừng hoạt động**. Lịch sử số liệu vẫn giữ, có thể **Khôi phục**.
- Nút đồng hồ: xem KPI 12 tháng gần nhất của nhân viên.

## 7. Cài đặt

- **Target và mức phạt theo tháng**: target TT chi nhánh, target đánh giá, mức phạt mỗi 1% thiếu so với Target (mặc định 50.000 đ), có trừ bill BH khỏi số bill khi tính % hay không. Áp dụng từ tháng chọn trở đi, tháng trước giữ nguyên.
  - Phạt = số % thiếu so với Target TT của nhân viên × mức phạt, tính trên lũy kế tháng. Ví dụ Target 95%, đạt 90%, thiếu 5%, phạt 250.000 đ.
  - Tháng nào đã lưu cách phạt theo số TT (bản 0.2.0) sẽ hiện nhắc; bấm **Lưu cài đặt tháng** để chuyển về phạt theo %.
- Tên chi nhánh, giao diện sáng/tối.
- Tài khoản quản lý: thêm, khóa/mở, đổi PIN.

## 8. Báo cáo

Mục **Báo cáo & Thống kê**: chọn khoảng thời gian và nhân viên, tick loại báo cáo, bấm:

- **Excel**: mỗi loại báo cáo một sheet.
- **CSV**: một loại báo cáo (loại đầu tiên đã chọn), mở được bằng Excel.
- **In / PDF**: chọn máy in "Microsoft Print to PDF" để lưu PDF.

## 9. Sao lưu và phục hồi

Mục **Sao lưu & Phục hồi**:

- **Sao lưu ngay**: tạo file `.db`. Nên chép thêm ra USB hoặc Google Drive định kỳ. Có thể chọn thư mục khác và đặt tên file.
- **Sao lưu tự động**: mỗi ngày lần đầu mở phần mềm. Phần mềm cũng tự sao lưu trước khi cập nhật, nâng cấp dữ liệu, phục hồi và nhập dữ liệu cũ. Giữ lại số bản tự động theo cấu hình (mặc định 30). Bản thủ công không bao giờ tự xóa.
- **Xuất JSON**: toàn bộ dữ liệu dạng đọc được, dùng để lưu trữ.
- **Phục hồi**: chọn file `.db` hoặc bấm **Khôi phục** trong lịch sử. Phần mềm kiểm tra file, hiện thông tin (dung lượng, số nhân viên, số ca, số dòng số liệu, khoảng ngày có dữ liệu), tự sao lưu dữ liệu hiện tại rồi mới ghi đè. File hỏng sẽ bị từ chối.

## 10. Câu hỏi thường gặp

**Đổi target tháng này có làm đổi số liệu tháng trước không?** Không. Target lưu theo từng tháng.

**Đánh giá cũ từ bản HTML nằm ở đâu?** Ở cột "ĐG chưa phân loại (cũ)". Phần mềm không tự chia vào CRM/Zalo/QR vì không biết nguồn.

**Chuyển sang máy khác?** Cài phần mềm trên máy mới, sao lưu ở máy cũ, chép file `.db` sang, rồi **Phục hồi**.
