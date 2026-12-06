//! Test nghiệp vụ trên database SQLite thật (file tạm).

use ttbill_core::{
    auth, backup, calc, calc::Status, employees, entries, entries::EntryValues, export, import, model, settings, shifts,
    shifts::ShiftStatus, Error, Store,
};

struct Env {
    _dir: tempfile::TempDir,
    store: Store,
    root: std::path::PathBuf,
}

fn env() -> Env {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let store = Store::open(root.join("data/ttbill.db"), root.join("backups"), "0.1.0").unwrap();
    Env { _dir: dir, store, root }
}

fn emp(s: &mut Store, name: &str, target: i64, month: &str) -> i64 {
    employees::add(s, &employees::EmployeeInput { name: name.into(), note: String::new() }, target, month).unwrap().id
}

fn vals(bill: i64, tt: i64) -> EntryValues {
    EntryValues { bill: Some(bill), tt: Some(tt), ..Default::default() }
}

fn manager(s: &Store) -> auth::Manager {
    if !auth::has_any(s).unwrap() {
        auth::create_first(s, "Quản lý", "1234").unwrap();
    }
    auth::verify_pin(s, auth::list(s).unwrap()[0].id, "1234").unwrap()
}

#[test]
fn employees_add_edit_deactivate_keep_history() {
    let mut e = env();
    let s = &mut e.store;
    let a = emp(s, "Nam NH", 90, "2026-12");
    assert!(employees::add(s, &employees::EmployeeInput { name: "nam  nh".into(), note: "".into() }, 90, "2026-12").is_err());
    employees::update(s, a, &employees::EmployeeInput { name: "NAM NH".into(), note: "ca sáng".into() }).unwrap();
    shifts::open(s, "2026-12-01", "Nam").unwrap();
    entries::save(s, "2026-12-01", a, &vals(10, 9), "Nam").unwrap();
    employees::set_active(s, a, false).unwrap();
    // Đã nghỉ nhưng có số liệu: vẫn có trong báo cáo tháng
    let m = model::month_model(s, "2026-12").unwrap();
    assert_eq!(m.total.emp[&a].tt, 9);
    assert!(!m.emps[0].active);
    employees::set_active(s, a, true).unwrap();
    assert!(employees::get(s, a).unwrap().active);
}

#[test]
fn targets_are_per_month_and_not_retroactive() {
    let mut e = env();
    let s = &mut e.store;
    let a = emp(s, "A", 90, "2026-11");
    settings::set_branch_for_month(s, "2026-11", &settings::BranchSettings { penalty_rate: 50_000, ..Default::default() }).unwrap();
    shifts::open(s, "2026-11-10", "A").unwrap();
    entries::save(s, "2026-11-10", a, &vals(10, 8), "A").unwrap(); // 80%
    let before = model::month_model(s, "2026-11").unwrap().total.penalty;
    assert_eq!(before, 10 * 50_000);
    // Tháng 12 giao target mới và mức phạt mới: tháng 11 không đổi
    settings::set_targets_for_month(s, "2026-12", &[settings::TargetAssign { employee_id: a, target: 120 }]).unwrap();
    settings::set_branch_for_month(s, "2026-12", &settings::BranchSettings { penalty_rate: 1, ..Default::default() }).unwrap();
    assert_eq!(model::month_model(s, "2026-11").unwrap().total.penalty, before);
    assert_eq!(settings::emp_target(s, a, "2026-12").unwrap(), (120, true));
    // Tháng chưa giao kế thừa tháng gần nhất trước đó
    assert_eq!(settings::emp_target(s, a, "2027-01").unwrap(), (120, false));
    assert_eq!(settings::emp_target(s, a, "2026-10").unwrap(), (95, false));
    assert!(settings::set_targets_for_month(s, "2026-12", &[settings::TargetAssign { employee_id: a, target: 0 }]).is_err());
}

#[test]
fn shift_lifecycle_and_lock() {
    let mut e = env();
    let s = &mut e.store;
    let a = emp(s, "A", 95, "2026-12");
    let d = "2026-12-06";
    assert!(entries::save(s, d, a, &vals(1, 1), "A").is_err()); // chưa mở ca
    assert_eq!(shifts::open(s, d, "A").unwrap().status, ShiftStatus::Open);
    assert!(shifts::open(s, d, "A").is_err());
    entries::save(s, d, a, &vals(10, 10), "A").unwrap();
    shifts::close(s, d, "A").unwrap();
    let err = entries::save(s, d, a, &vals(10, 9), "A").unwrap_err();
    assert!(matches!(err, Error::Invalid(_)));
    let m = manager(s);
    shifts::reopen(s, d, &m, "sửa số bill").unwrap();
    entries::save(s, d, a, &vals(10, 9), "A").unwrap();
    let ev = shifts::events(s, d).unwrap();
    assert_eq!(ev.iter().map(|x| x.action.as_str()).collect::<Vec<_>>(), ["open", "close", "reopen"]);
    assert_eq!(ev[2].by_name.as_deref(), Some("Quản lý"));
    assert!(auth::verify_pin(s, m.id, "9999").is_err());
}

#[test]
fn entry_validation() {
    let mut e = env();
    let s = &mut e.store;
    let a = emp(s, "A", 95, "2026-12");
    let d = "2026-12-06";
    shifts::open(s, d, "A").unwrap();
    let bad = |v: EntryValues| entries::validate(&v).is_err();
    assert!(bad(EntryValues { bill: Some(-1), ..Default::default() }));
    assert!(bad(EntryValues { bill: Some(3), nobill: Some(4), ..Default::default() }));
    assert!(bad(EntryValues { nobill: Some(1), ..Default::default() }));
    assert!(bad(EntryValues { tt: Some(1_000_000), ..Default::default() }));
    assert!(!bad(EntryValues { bill: Some(4), nobill: Some(4), reason: "Bill BH".into(), ..Default::default() }));
    // Lý do chỉ giữ khi có bill không TT (như bản gốc)
    let saved = entries::save(s, d, a, &EntryValues { bill: Some(5), reason: "x".into(), ..Default::default() }, "A").unwrap().unwrap();
    assert_eq!(saved.values.reason, "");
    // Xóa hết ô thì xóa dòng
    assert!(entries::save(s, d, a, &EntryValues::default(), "A").unwrap().is_none());
    assert!(!entries::anomalies(&EntryValues { bill: Some(0), tt: Some(3), ..Default::default() }).is_empty());
}

#[test]
fn branch_totals_reviews_counter_and_nobill() {
    let mut e = env();
    let s = &mut e.store;
    settings::set_branch_for_month(s, "2026-12", &settings::BranchSettings { exclude_nobill: true, ..Default::default() }).unwrap();
    let a = emp(s, "A", 95, "2026-12");
    let b = emp(s, "B", 90, "2026-12");
    let d = "2026-12-06";
    shifts::open(s, d, "A").unwrap();
    entries::save(s, d, a, &EntryValues { bill: Some(10), tt: Some(8), review_crm: Some(2), review_zalo: Some(1), review_qr: Some(3), nobill: Some(2), reason: "Bill BH".into() }, "A").unwrap();
    entries::save(s, d, b, &EntryValues { bill: Some(10), tt: Some(9), review_qr: Some(1), ..Default::default() }, "A").unwrap();
    let qv = entries::CounterValues { tt: Some(3), review_zalo: Some(2), note: "khách quay lại".into(), ..Default::default() };
    entries::save_counter(s, d, &qv, "A").unwrap();
    assert!(entries::save_counter(s, d, &entries::CounterValues { review_qr: Some(-1), ..Default::default() }, "A").is_err());
    let sheet = model::day_sheet(s, d).unwrap();
    let day = sheet.day.unwrap();
    assert_eq!(day.tot_bill, 20);
    assert_eq!(day.tot_base, 18); // trừ 2 bill BH
    assert_eq!(day.tot_tt, 20); // 8 + 9 + quầy bù 3
    assert_eq!(day.tot_pct, Some(111)); // round(20 * 100 / 18)
    // đánh giá tại quầy (Zalo 2) cộng vào chi nhánh, không vào nhân viên
    assert_eq!((day.reviews.crm, day.reviews.zalo, day.reviews.qr), (2, 3, 4));
    assert_eq!(day.qb_reviews.zalo, 2);
    assert_eq!(day.review_pct, Some(50)); // round(9 * 100 / 18)
    assert_eq!(day.emp.values().map(|e| e.reviews.zalo).sum::<i64>(), 1);
    let ra = &sheet.rows[0];
    assert_eq!((ra.day_pct, ra.day_status), (Some(100), Status::Ok)); // 8/8
    assert_eq!(sheet.rows[1].day_pct, Some(90));
    assert_eq!(sheet.achieved_count, 2);
    // Dashboard 1 tháng trùng model tháng
    let r = model::range_summary(s, "2026-12-01", "2026-12-31").unwrap();
    let m = model::month_model(s, "2026-12").unwrap();
    assert_eq!((r.tot_pct, r.penalty, r.qb, r.tot_review), (m.total.tot_pct, m.total.penalty, m.total.qb, m.total.tot_review));
    assert_eq!((r.tot_review, r.qb_reviews.zalo), (9, 2));
}

#[test]
fn penalty_per_missing_tt_from_chosen_month() {
    let mut e = env();
    let s = &mut e.store;
    // Tháng 11 phạt theo % (cách gốc), từ tháng 12 phạt theo số TT thiếu.
    settings::set_branch_for_month(s, "2026-11", &settings::BranchSettings { penalty_rate: 50_000, ..Default::default() }).unwrap();
    let tt_mode = settings::BranchSettings { penalty_rate: 20_000, penalty_mode: calc::PenaltyMode::Tt, ..Default::default() };
    settings::set_branch_for_month(s, "2026-12", &tt_mode).unwrap();
    let a = emp(s, "A", 90, "2026-11");
    for d in ["2026-11-10", "2026-12-10"] {
        shifts::open(s, d, "A").unwrap();
        entries::save(s, d, a, &EntryValues { bill: Some(20), tt: Some(10), ..Default::default() }, "A").unwrap();
    }
    // 10/20 = 50%, target 90: thiếu 40 điểm; cần ceil(89.5*20/100)=18 TT, đang có 10 => thiếu 8 TT
    let nov = model::month_model(s, "2026-11").unwrap();
    assert_eq!(nov.total.emp[&a].penalty, 40 * 50_000);
    let dec = model::month_model(s, "2026-12").unwrap();
    assert_eq!((dec.total.emp[&a].need, dec.total.emp[&a].penalty), (8, 8 * 20_000));
    assert_eq!(dec.total.penalty, 160_000);
    // Tháng sau kế thừa cách phạt mới
    assert_eq!(settings::branch_for_month(s, "2027-01").unwrap().settings.penalty_mode, calc::PenaltyMode::Tt);
}

#[test]
fn backup_and_restore() {
    let mut e = env();
    let s = &mut e.store;
    let a = emp(s, "A", 95, "2026-12");
    shifts::open(s, "2026-12-06", "A").unwrap();
    entries::save(s, "2026-12-06", a, &vals(10, 10), "A").unwrap();
    let dest = e.root.join("usb");
    let rec = backup::create(s, backup::Kind::Manual, Some(&dest), Some("truoc-sua")).unwrap();
    assert!(rec.file_name == "truoc-sua.db" && rec.size_bytes.unwrap() > 0);
    assert!(backup::create(s, backup::Kind::Manual, Some(&dest), Some("truoc-sua")).is_err()); // không ghi đè
    let info = backup::inspect(std::path::Path::new(&rec.file_path));
    assert!(info.valid && info.entries == 1 && info.employees == 1);

    // Sửa dữ liệu rồi phục hồi
    entries::save(s, "2026-12-06", a, &vals(10, 1), "A").unwrap();
    let m = manager(s);
    let res = backup::restore(s, std::path::Path::new(&rec.file_path), &m).unwrap();
    assert_eq!(entries::get(s, "2026-12-06", a).unwrap().unwrap().values.tt, Some(10));
    assert!(std::path::Path::new(&res.safety_backup.file_path).exists());
    assert!(backup::list(s).unwrap().iter().any(|b| b.kind == "pre_restore"));

    // File hỏng: từ chối, không đụng database
    let junk = e.root.join("junk.db");
    std::fs::write(&junk, b"not a database at all, definitely").unwrap();
    assert!(!backup::inspect(&junk).valid);
    let m = manager(s);
    assert!(backup::restore(s, &junk, &m).is_err());
    assert_eq!(entries::get(s, "2026-12-06", a).unwrap().unwrap().values.tt, Some(10));
}

#[test]
fn auto_backup_retention_and_update_backup() {
    let e = env();
    let s = &e.store;
    backup::set_policy(s, true, 2).unwrap();
    assert!(backup::auto_daily(s).unwrap().is_some());
    assert!(backup::auto_daily(s).unwrap().is_none()); // đã có bản hôm nay
    for _ in 0..3 {
        backup::create(s, backup::Kind::PreUpdate, None, None).unwrap();
    }
    backup::create(s, backup::Kind::Manual, None, Some("tay")).unwrap();
    backup::prune(s).unwrap();
    let list = backup::list(s).unwrap();
    assert_eq!(list.iter().filter(|b| b.kind != "manual").count(), 2);
    assert_eq!(list.iter().filter(|b| b.kind == "manual").count(), 1);

    // Mở lại bằng phiên bản app mới: tự sao lưu pre_update
    let db = e.root.join("data/ttbill.db");
    drop(e.store);
    let s2 = Store::open(&db, e.root.join("backups"), "0.2.0").unwrap();
    assert!(backup::list(&s2).unwrap().iter().any(|b| b.kind == "pre_update"));
}

#[test]
fn legacy_import_matches_html_results() {
    let mut e = env();
    let s = &mut e.store;
    // Dữ liệu mẫu của bản HTML + kết quả mà code JS gốc tính (xem legacy/gen-parity.cjs)
    let export = serde_json::json!({
        "format": "tt-bill-export",
        "docs": {
            "config/main": { "penaltyRate": 50000, "branchTarget": 85, "dgTarget": 30, "employees": [
                { "id": "ngoantt", "name": "NGOANTT", "target": 90 }, { "id": "nghianv", "name": "NGHĨANV", "target": 100 },
                { "id": "cu", "name": "NV CŨ", "target": 95, "active": false } ] },
            "shifts/2026-11-01": { "date": "2026-11-01", "month": "2026-11", "status": "closed", "imported": true },
            "entries/2026-11-01_ngoantt": { "date": "2026-11-01", "month": "2026-11", "emp": "ngoantt", "bill": 8, "tt": 4, "dg": 2, "nobill": null, "reason": "" },
            "entries/2026-11-01_nghianv": { "date": "2026-11-01", "month": "2026-11", "emp": "nghianv", "bill": 12, "tt": 11, "dg": null },
            "entries/2026-11-01_qb": { "date": "2026-11-01", "month": "2026-11", "emp": "qb", "tt": 4 }
        },
        "computed": { "2026-11": {
            "qb": 4, "totBill": 20, "totTT": 19, "totDG": 2, "totPct": 95, "dgPct": 10, "penalty": 2400000,
            "emp": {
                "ngoantt": { "bill": 8, "tt": 4, "dg": 2, "pct": 50, "dgPct": 25, "target": 90, "status": "bad", "need": 4, "penalty": 2000000 },
                "nghianv": { "bill": 12, "tt": 11, "dg": 0, "pct": 92, "dgPct": 0, "target": 100, "status": "warn", "need": 1, "penalty": 400000 }
            } } }
    });
    let bytes = serde_json::to_vec(&export).unwrap();
    let pre = import::preview(s, &bytes).unwrap();
    assert!(!pre.committed && pre.mismatches.is_empty(), "{:?}", pre.mismatches);
    assert!(employees::list(s).unwrap().is_empty()); // preview không ghi
    let rep = import::import(s, &bytes, Some("export.json")).unwrap();
    assert!(rep.committed, "{:?}", rep.mismatches);
    assert_eq!((rep.employees, rep.shifts, rep.entries, rep.counter_entries), (3, 1, 2, 1));
    assert_eq!(rep.verified_months, ["2026-11"]);
    // dg cũ giữ ở cột chưa phân loại, không chia vào 3 nguồn
    let ng = employees::list(s).unwrap().into_iter().find(|x| x.legacy_id.as_deref() == Some("ngoantt")).unwrap();
    let st = entries::get(s, "2026-11-01", ng.id).unwrap().unwrap();
    assert_eq!((st.review_legacy, st.values.review_crm, st.values.review_zalo, st.values.review_qr), (Some(2), None, None, None));
    assert!(import::import(s, &bytes, None).is_err()); // không nhập trùng

    // Kết quả JS khác: rollback toàn bộ
    let mut e2 = env();
    let mut wrong = export.clone();
    wrong["computed"]["2026-11"]["penalty"] = 1.into();
    let rep = import::import(&mut e2.store, &serde_json::to_vec(&wrong).unwrap(), None).unwrap();
    assert!(!rep.committed && !rep.mismatches.is_empty());
    assert!(employees::list(&e2.store).unwrap().is_empty());
}

/// File thật do nút "Xuất dữ liệu" của bản HTML tạo ra (dữ liệu mẫu có sẵn trong HTML, chạy trên trình duyệt).
/// Tạo lại: node legacy/add-export-button.cjs ... rồi bấm nút, xem docs/CHUYEN-DU-LIEU.md.
#[test]
fn legacy_import_real_html_export_file() {
    let mut e = env();
    let bytes = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/sample-export.json")).unwrap();
    let rep = import::import(&mut e.store, &bytes, Some("sample-export.json")).unwrap();
    assert!(rep.committed && rep.mismatches.is_empty(), "{:?}", rep.mismatches);
    assert_eq!(rep.verified_months, ["2026-11"]);
    assert!(rep.entries > 0 && rep.employees > 0);
}

#[test]
fn reports_export_files() {
    let mut e = env();
    let s = &mut e.store;
    let a = emp(s, "=CMD", 95, "2026-12");
    shifts::open(s, "2026-12-06", "A").unwrap();
    entries::save(s, "2026-12-06", a, &EntryValues { bill: Some(10), tt: Some(9), review_zalo: Some(2), ..Default::default() }, "A").unwrap();
    let kinds = [export::ReportKind::Daily, export::ReportKind::Employees, export::ReportKind::Reviews, export::ReportKind::Detail];
    let xlsx = e.root.join("bao-cao.xlsx");
    export::export_report(s, &kinds, "2026-12-01", "2026-12-31", None, &xlsx).unwrap();
    assert!(std::fs::metadata(&xlsx).unwrap().len() > 1000);
    let csv = e.root.join("nv.csv");
    export::export_report(s, &[export::ReportKind::Employees], "2026-12-01", "2026-12-31", Some(a), &csv).unwrap();
    let text = std::fs::read_to_string(&csv).unwrap();
    assert!(text.contains("\"'=CMD\"") && text.contains("90%"), "{text}");
    let json = export::export_json(s).unwrap();
    assert_eq!(json["tables"]["daily_entries"].as_array().unwrap().len(), 1);
    assert!(json["tables"].get("managers").is_none());
}

/// Database tạo bởi bản 0.1.0 (schema 1) được nâng cấp: sao lưu trước, giữ số liệu và cách phạt cũ.
#[test]
fn migrates_v1_database_with_backup() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("data/ttbill.db");
    std::fs::create_dir_all(db.parent().unwrap()).unwrap();
    {
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch(include_str!("../migrations/0001_init.sql")).unwrap();
        c.execute_batch(
            "PRAGMA user_version = 1;
             INSERT INTO branch_settings VALUES ('2026-11', 85, 30, 50000, 0);
             INSERT INTO counter_entries(work_date, tt, note, updated_at) VALUES ('2026-11-02', 4, '', 'x');",
        )
        .unwrap();
    }
    let s = Store::open(&db, dir.path().join("backups"), "0.2.0").unwrap();
    assert_eq!(s.schema_version().unwrap(), 2);
    assert!(backup::list(&s).unwrap().iter().any(|b| b.kind == "pre_migration"));
    let b = settings::branch_for_month(&s, "2026-11").unwrap().settings;
    assert_eq!((b.penalty_rate, b.penalty_mode), (50000, calc::PenaltyMode::Pct));
    let c = entries::get_counter(&s, "2026-11-02").unwrap().unwrap();
    assert_eq!((c.tt, c.review_crm), (Some(4), None));
}
