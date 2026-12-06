-- Đánh giá tại quầy (lễ tân), cộng vào tổng đánh giá chi nhánh.
ALTER TABLE counter_entries ADD COLUMN review_crm  INTEGER CHECK (review_crm >= 0);
ALTER TABLE counter_entries ADD COLUMN review_zalo INTEGER CHECK (review_zalo >= 0);
ALTER TABLE counter_entries ADD COLUMN review_qr   INTEGER CHECK (review_qr >= 0);

-- Cách tính phạt theo tháng: 'pct' (bản gốc, mỗi điểm % thiếu) hoặc 'tt' (mỗi TT thiếu).
-- Các tháng đã cấu hình giữ 'pct' nên số liệu cũ không đổi.
ALTER TABLE branch_settings ADD COLUMN penalty_mode TEXT NOT NULL DEFAULT 'pct' CHECK (penalty_mode IN ('pct', 'tt'));
