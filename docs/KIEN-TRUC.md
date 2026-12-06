# Kiến trúc

## Thành phần

```
crates/core      Lõi nghiệp vụ Rust, không phụ thuộc giao diện: công thức, SQLite, sao lưu, nhập dữ liệu cũ, xuất báo cáo
src-tauri        Vỏ desktop Tauri: mở database, phiên quản lý (PIN), các lệnh gọi từ giao diện
src              Giao diện React: chỉ hiển thị, mọi số liệu KPI do backend tính
legacy           Code JS gốc (calc.cjs, chép nguyên văn) để kiểm thử đối chiếu, nút xuất dữ liệu cho bản HTML
```

Giao diện không tự tính KPI. Ngoại lệ duy nhất: đường "lũy kế" trên biểu đồ tiến độ dùng cùng công thức `pct` để vẽ, không lưu.

## Công thức (giữ nguyên bản HTML)

- `pct(n, d) = d > 0 ? round(n × 100 / d) : null`; số âm/trống coi là 0.
- Bill dùng để tính `base = trừ BH ? max(0, bill − bill BH không TT) : bill`.
- Trạng thái: `ok` nếu tỷ lệ ≥ target; `warn` nếu thiếu ≤ 10 điểm; `bad` nếu thiếu hơn; `none` nếu chưa có bill.
- Số TT còn cần: `max(0, ceil((target − 0.5) × base / 100 − 1e-9))` trừ TT đã có.
- Phạt tháng mỗi nhân viên, theo cách phạt cấu hình cho tháng (`branch_settings.penalty_mode`):
  - `pct` (bản gốc, mặc định): `max(0, target − tỷ lệ lũy kế tháng) × mức phạt`
  - `tt`: `số TT còn thiếu (need) × mức phạt`
  - Phạt chi nhánh = tổng phạt nhân viên.
- TT quầy bù và đánh giá tại quầy lễ tân cộng vào tổng chi nhánh, không tính cho nhân viên nào.
- Đánh giá = CRM + Zalo + QR + "chưa phân loại" (trường `dg` cũ, không bao giờ chia vào 3 nguồn).
- Target nhân viên và cài đặt chi nhánh lưu theo tháng, tháng chưa cấu hình kế thừa tháng gần nhất trước đó. Đổi target không áp ngược.

`crates/core/tests/parity.rs` chạy `legacy/gen-parity.cjs` (code `Calc.compute` gốc) trên 305 bộ dữ liệu và so sánh từng con số với engine Rust.

## Cơ sở dữ liệu

SQLite (WAL, `synchronous=FULL`, khóa ngoại bật). Migration trong `crates/core/migrations/NNNN_*.sql`, đánh số bằng `PRAGMA user_version`.
Trước khi chạy migration, phần mềm tự sao lưu (`pre_migration`). Khi phiên bản phần mềm đổi, tự sao lưu (`pre_update`).

Bảng chính: `employees`, `employee_targets`, `branch_settings`, `shifts`, `shift_events`, `daily_entries`, `counter_entries`, `managers`, `backups`, `import_runs`, `app_settings`.

## Sao lưu và phục hồi

- Sao lưu bằng `VACUUM INTO` ra file `.db` hoàn chỉnh; không ghi đè file có sẵn.
- Loại: thủ công, hằng ngày, trước migration, trước cập nhật, trước phục hồi, trước nhập dữ liệu cũ.
- Dọn bản cũ chỉ áp dụng cho bản tự động trong thư mục sao lưu; bản thủ công không bao giờ bị xóa.
- Phục hồi: kiểm tra header SQLite, `integrity_check`, phiên bản dữ liệu, đủ bảng; sao lưu dữ liệu hiện tại; rồi mới thay file.

## Bảo mật

Thao tác quản lý (target, cài đặt, mở lại ca, phục hồi, nhân viên) cần PIN quản lý (băm Argon2). Phiên quản lý hết sau 15 phút không thao tác. Kiểm tra quyền nằm ở backend.

## Kiểm thử

```bash
cargo test --workspace
```

- Đơn vị: công thức.
- Đối chiếu: 305 bộ dữ liệu với code JS gốc.
- Dịch vụ: nhân viên, target không áp ngược, vòng đời ca, kiểm tra dữ liệu nhập, tổng hợp, sao lưu/phục hồi (kể cả file hỏng), dọn bản cũ, nhập dữ liệu cũ (khớp số, rollback khi lệch, file xuất thật từ bản HTML), xuất Excel/CSV.
