# Theo dõi TT/Bill (desktop)

Phần mềm Windows theo dõi tỷ lệ xin thông tin (TT) trên bill và đánh giá (App CRM, Zalo, QR) theo nhân viên, theo ca, theo tháng. Viết lại từ bản HTML "Theo dõi TT_Bill.html", giữ nguyên công thức KPI và tiền phạt.

- Tauri 2 + Rust (nghiệp vụ, SQLite) · React + TypeScript + Tailwind (giao diện) · Recharts (biểu đồ)
- Dữ liệu nằm trên máy cài đặt: `%APPDATA%\vn.icool.ttbill\data\ttbill.db`, sao lưu ở `%APPDATA%\vn.icool.ttbill\backups\`

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/HUONG-DAN-SU-DUNG.md](docs/HUONG-DAN-SU-DUNG.md) | Cài đặt, nhập số liệu, kết ca, dashboard, báo cáo, sao lưu |
| [docs/HUONG-DAN-CAP-NHAT.md](docs/HUONG-DAN-CAP-NHAT.md) | Cập nhật phiên bản và phát hành bản mới |
| [docs/CHUYEN-DU-LIEU.md](docs/CHUYEN-DU-LIEU.md) | Chuyển dữ liệu từ bản HTML cũ |
| [docs/KIEN-TRUC.md](docs/KIEN-TRUC.md) | Kiến trúc, công thức, cơ sở dữ liệu, kiểm thử |

## Phát triển

Cần Node 22+, Rust stable. Trên Windows cần WebView2 (có sẵn trên Windows 10/11).

```bash
npm ci
npm run tauri dev        # chạy app
cargo test --workspace   # kiểm thử, gồm đối chiếu công thức với code JS gốc (cần node)
npm run tauri build      # tạo bộ cài .exe/.msi (chạy trên Windows)
```

Bộ cài Windows được GitHub Actions build tự động khi đẩy tag `v*` (xem `.github/workflows/release.yml`).
