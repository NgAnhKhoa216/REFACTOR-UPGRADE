# Hướng dẫn cập nhật phiên bản

## Cho người dùng ở chi nhánh

1. Mở phần mềm, vào **Sao lưu & Phục hồi**, bấm **Sao lưu ngay**. (Phần mềm cũng tự sao lưu khi phát hiện phiên bản mới, đây là lớp an toàn thêm.)
2. Đóng phần mềm.
3. Tải bộ cài mới ở trang Releases, chạy như lần đầu. Bộ cài thay chương trình, **không đụng tới dữ liệu** (`%APPDATA%\vn.icool.ttbill`).
4. Mở lại phần mềm. Lần đầu sau cập nhật:
   - Tự tạo bản sao lưu loại "Trước cập nhật".
   - Nếu bản mới cần nâng cấp cấu trúc dữ liệu, tự tạo bản "Trước nâng cấp dữ liệu" rồi mới nâng cấp.
5. Kiểm tra **Cài đặt > Thông tin phần mềm** thấy số phiên bản mới.

### Nếu bản mới có lỗi

1. Gỡ bản mới, cài lại bản cũ (trang Releases giữ mọi phiên bản).
2. Vào **Sao lưu & Phục hồi**, khôi phục bản "Trước cập nhật" hoặc "Trước nâng cấp dữ liệu" gần nhất.

Bản cũ không mở được database đã nâng cấp bởi bản mới hơn; khi đó phải phục hồi bản sao lưu trước nâng cấp.

## Cho người phát hành (developer)

1. Tăng số phiên bản ở cả 3 chỗ: `package.json`, `src-tauri/tauri.conf.json`, `Cargo.toml` (mục `[workspace.package]`).
2. Thay đổi cấu trúc dữ liệu: thêm file mới `crates/core/migrations/000N_ten.sql` và thêm vào danh sách `MIGRATIONS` trong `crates/core/src/db.rs`. Không sửa migration đã phát hành. Không xóa cột/bảng có dữ liệu lịch sử.
3. `cargo test --workspace` và `npm run build` phải qua.
4. Merge vào `main`, tạo tag rồi đẩy:
   ```bash
   git tag v0.2.0
   git push origin v0.2.0
   ```
5. GitHub Actions (`Release`) build trên Windows, tạo Release kèm file `-setup.exe` và `.msi`.
6. Kiểm tra cài thử bộ cài trên một máy Windows trước khi gửi cho chi nhánh.

Không được đổi công thức KPI/phạt. Test đối chiếu (`crates/core/tests/parity.rs`) sẽ báo lỗi nếu công thức lệch so với bản HTML gốc.
