-- Phiên bản 1: schema khởi tạo.
-- Không lưu số đã tính (%, phạt): mọi chỉ số được tính lại bằng crates/core/src/calc.rs.

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Tài khoản quản lý (mở lại ca, sửa cài đặt, phục hồi dữ liệu). Nhân viên không cần tài khoản.
CREATE TABLE managers (
  id           INTEGER PRIMARY KEY,
  display_name TEXT NOT NULL,
  pin_hash     TEXT NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at   TEXT NOT NULL
);

CREATE TABLE employees (
  id             INTEGER PRIMARY KEY,
  legacy_id      TEXT UNIQUE,              -- id ở bản HTML, vd 'namnh'
  name           TEXT NOT NULL CHECK (length(trim(name)) > 0),
  active         INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order     INTEGER NOT NULL DEFAULT 0,
  note           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  deactivated_at TEXT
);

-- Target TT cá nhân do quản lý giao theo tháng. Tháng chưa giao dùng tháng gần nhất trước đó.
CREATE TABLE employee_targets (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  month       TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  tt_target   INTEGER NOT NULL CHECK (tt_target BETWEEN 1 AND 200),
  PRIMARY KEY (employee_id, month)
);

-- Cấu hình chi nhánh theo tháng. Tháng chưa cấu hình dùng tháng gần nhất trước đó.
CREATE TABLE branch_settings (
  month          TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  branch_target  INTEGER NOT NULL CHECK (branch_target BETWEEN 1 AND 200),
  review_target  INTEGER NOT NULL CHECK (review_target BETWEEN 1 AND 200),
  penalty_rate   INTEGER NOT NULL CHECK (penalty_rate >= 0),
  exclude_nobill INTEGER NOT NULL CHECK (exclude_nobill IN (0, 1))
);

CREATE TABLE shifts (
  work_date        TEXT PRIMARY KEY CHECK (work_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status           TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  opened_at        TEXT,
  opened_by        TEXT,                   -- tên người mở ca
  closed_at        TEXT,
  closed_by        TEXT,
  imported         INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
  legacy_opened_by TEXT,                   -- id tài khoản Claude ở bản HTML
  legacy_closed_by TEXT
);

CREATE TABLE shift_events (
  id        INTEGER PRIMARY KEY,
  work_date TEXT NOT NULL REFERENCES shifts(work_date),
  action    TEXT NOT NULL CHECK (action IN ('open', 'close', 'reopen')),
  at        TEXT NOT NULL,
  by_name   TEXT,
  reason    TEXT
);
CREATE INDEX shift_events_date ON shift_events(work_date);

CREATE TABLE daily_entries (
  work_date     TEXT NOT NULL CHECK (work_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  employee_id   INTEGER NOT NULL REFERENCES employees(id),
  bill          INTEGER CHECK (bill >= 0),
  tt            INTEGER CHECK (tt >= 0),
  review_crm    INTEGER CHECK (review_crm >= 0),
  review_zalo   INTEGER CHECK (review_zalo >= 0),
  review_qr     INTEGER CHECK (review_qr >= 0),
  review_legacy INTEGER CHECK (review_legacy >= 0),  -- 'dg' của bản HTML: chưa phân loại, chỉ ghi khi import
  nobill        INTEGER CHECK (nobill >= 0),
  nobill_reason TEXT NOT NULL DEFAULT '' CHECK (length(nobill_reason) <= 120),
  legacy_flags  TEXT NOT NULL DEFAULT '',            -- vd 'nobill_gt_bill' cho dữ liệu cũ
  updated_at    TEXT NOT NULL,
  updated_by    TEXT,
  PRIMARY KEY (work_date, employee_id)
);
CREATE INDEX daily_entries_emp ON daily_entries(employee_id, work_date);

-- TT quầy bù theo ngày
CREATE TABLE counter_entries (
  work_date  TEXT PRIMARY KEY CHECK (work_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  tt         INTEGER CHECK (tt >= 0),
  note       TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE backups (
  id             INTEGER PRIMARY KEY,
  created_at     TEXT NOT NULL,
  file_path      TEXT NOT NULL,
  size_bytes     INTEGER,
  kind           TEXT NOT NULL CHECK (kind IN ('manual', 'daily', 'pre_migration', 'pre_update', 'pre_restore', 'pre_import')),
  status         TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  error          TEXT,
  schema_version INTEGER
);

CREATE TABLE import_runs (
  id            INTEGER PRIMARY KEY,
  at            TEXT NOT NULL,
  source_name   TEXT,
  source_sha256 TEXT NOT NULL UNIQUE,
  report_json   TEXT NOT NULL
);
