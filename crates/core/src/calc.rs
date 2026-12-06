//! Công thức KPI và tiền phạt.
//!
//! Đây là bản chuyển NGUYÊN VẸN của `Calc` trong file HTML gốc
//! (`legacy/calc.cjs`). Mọi thay đổi ở đây phải giữ test đối chiếu
//! `tests/parity.rs` xanh: kết quả phải giống hệt code JS gốc.
//!
//! Khác biệt duy nhất so với bản gốc: trường `dg` được tách thành 3 nguồn
//! (App CRM, Zalo, QR) cộng 1 cột "chưa phân loại" giữ dữ liệu cũ.
//! Tổng đánh giá = CRM + Zalo + QR + chưa phân loại, và được dùng ở mọi chỗ
//! bản gốc dùng `dg`, nên với dữ liệu cũ kết quả không đổi.
//!
//! Bổ sung sau bản gốc (mặc định tắt nên dữ liệu cũ cho kết quả y hệt):
//! * Đánh giá tại quầy (lễ tân): cộng vào tổng đánh giá chi nhánh, không tính cho nhân viên nào.
//! * Cách phạt `PerTt`: phạt = số TT còn thiếu trong tháng × mức phạt. Cách gốc là `Pct`.

use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// `n(v)` của bản gốc: số hữu hạn > 0 thì giữ, còn lại là 0.
fn n(v: Option<i64>) -> i64 {
    match v {
        Some(x) if x > 0 => x,
        _ => 0,
    }
}

/// `pct(n, d)`: `d > 0 ? Math.round(n * 100 / d) : null`.
/// Với số không âm, `f64::round` (làm tròn .5 ra xa 0) trùng `Math.round`.
pub fn pct(num: i64, den: i64) -> Option<i64> {
    if den > 0 {
        Some((num as f64 * 100.0 / den as f64).round() as i64)
    } else {
        None
    }
}

/// Số TT tối thiểu để tỷ lệ (đã làm tròn) đạt target.
pub fn min_needed(bill: i64, target: i64) -> i64 {
    let v = ((target as f64 - 0.5) * bill as f64 / 100.0 - 1e-9).ceil();
    (v as i64).max(0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Chưa có bill (tỷ lệ = null)
    None,
    /// Đạt
    Ok,
    /// Thiếu tới 10 điểm
    Warn,
    /// Thiếu hơn 10 điểm
    Bad,
}

pub fn status(p: Option<i64>, target: i64) -> Status {
    match p {
        None => Status::None,
        Some(p) if p >= target => Status::Ok,
        Some(p) if target - p <= 10 => Status::Warn,
        Some(_) => Status::Bad,
    }
}

/// Cách tính tiền phạt tháng.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PenaltyMode {
    /// Bản gốc: mỗi điểm % thấp hơn target × mức phạt
    #[default]
    Pct,
    /// Mỗi TT còn thiếu để đạt target × mức phạt
    Tt,
}

impl PenaltyMode {
    pub fn as_str(self) -> &'static str {
        match self {
            PenaltyMode::Pct => "pct",
            PenaltyMode::Tt => "tt",
        }
    }
    pub fn parse(v: &str) -> Self {
        if v == "tt" { PenaltyMode::Tt } else { PenaltyMode::Pct }
    }
}

/// Cấu hình áp dụng cho một tháng (target đã được giao cho tháng đó).
#[derive(Debug, Clone)]
pub struct MonthConfig {
    pub branch_target: i64,
    pub review_target: i64,
    pub penalty_rate: i64,
    pub penalty_mode: PenaltyMode,
    pub exclude_nobill: bool,
    pub employees: Vec<EmpConfig>,
}

#[derive(Debug, Clone)]
pub struct EmpConfig {
    pub id: i64,
    pub name: String,
    pub target: i64,
    pub active: bool,
}

/// Một dòng số liệu nhân viên trong ngày, đúng như lưu trong DB (null = chưa nhập).
#[derive(Debug, Clone, Default)]
pub struct EntryInput {
    pub date: String,
    pub employee_id: i64,
    pub bill: Option<i64>,
    pub tt: Option<i64>,
    pub review_crm: Option<i64>,
    pub review_zalo: Option<i64>,
    pub review_qr: Option<i64>,
    pub review_legacy: Option<i64>,
    pub nobill: Option<i64>,
    pub reason: String,
}

/// Dòng quầy bù trong ngày: TT và đánh giá tại quầy (null = chưa nhập).
#[derive(Debug, Clone, Copy, Default)]
pub struct CounterInput {
    pub tt: Option<i64>,
    pub review_crm: Option<i64>,
    pub review_zalo: Option<i64>,
    pub review_qr: Option<i64>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Reviews {
    pub crm: i64,
    pub zalo: i64,
    pub qr: i64,
    /// `dg` của bản HTML, không xác định được nguồn
    pub legacy: i64,
}

/// Tỷ lệ đánh giá từng nguồn = pct(nguồn, base). Không có Target riêng: so với Target ĐG chung.
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourcePct {
    pub crm: Option<i64>,
    pub zalo: Option<i64>,
    pub qr: Option<i64>,
}

impl Reviews {
    pub fn pcts(&self, base: i64) -> SourcePct {
        SourcePct { crm: pct(self.crm, base), zalo: pct(self.zalo, base), qr: pct(self.qr, base) }
    }
    pub fn total(&self) -> i64 {
        self.crm + self.zalo + self.qr + self.legacy
    }
    pub fn add(&mut self, o: &Reviews) {
        self.crm += o.crm;
        self.zalo += o.zalo;
        self.qr += o.qr;
        self.legacy += o.legacy;
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmpDay {
    pub bill: i64,
    pub nb: i64,
    pub reason: String,
    pub base: i64,
    pub tt: i64,
    pub reviews: Reviews,
    pub review: i64,
    pub pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    /// Ô "Số bill" đã có giá trị (kể cả 0)
    pub entered: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub emp: BTreeMap<i64, EmpDay>,
    pub qb: i64,
    pub qb_pct: Option<i64>,
    /// Đánh giá tại quầy (đã gồm trong `reviews`)
    pub qb_reviews: Reviews,
    pub tot_bill: i64,
    pub tot_base: i64,
    pub tot_nb: i64,
    pub emp_tt: i64,
    pub tot_tt: i64,
    pub reviews: Reviews,
    pub tot_review: i64,
    pub tot_pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    pub short: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmpTotal {
    pub bill: i64,
    pub nb: i64,
    pub base: i64,
    pub tt: i64,
    pub reviews: Reviews,
    pub review: i64,
    pub pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    pub target: i64,
    pub status: Status,
    pub need: i64,
    pub penalty: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Total {
    pub emp: BTreeMap<i64, EmpTotal>,
    pub qb: i64,
    /// Đánh giá tại quầy (đã gồm trong `reviews`)
    pub qb_reviews: Reviews,
    pub tot_bill: i64,
    pub tot_base: i64,
    pub tot_nb: i64,
    pub tot_tt: i64,
    pub emp_tt: i64,
    pub reviews: Reviews,
    pub tot_review: i64,
    pub tot_pct: Option<i64>,
    pub qb_pct: Option<i64>,
    pub review_pct: Option<i64>,
    pub source_pct: SourcePct,
    pub short: Option<i64>,
    pub penalty: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmpRef {
    pub id: i64,
    pub name: String,
    pub target: i64,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthModel {
    pub month: String,
    pub dates: Vec<String>,
    pub emps: Vec<EmpRef>,
    pub days: BTreeMap<String, Day>,
    pub total: Total,
    pub bt: i64,
    pub dt: i64,
    pub rate: i64,
    pub penalty_mode: PenaltyMode,
    pub ex: bool,
}

/// `Calc.compute` của bản gốc.
///
/// * `entries`: các dòng của tháng (dòng ngoài tháng bị bỏ qua)
/// * `counter`: quầy bù theo ngày (TT + đánh giá tại quầy)
/// * `shift_dates`: các ngày có ca trong tháng
pub fn compute(
    cfg: &MonthConfig,
    entries: &[EntryInput],
    counter: &HashMap<String, CounterInput>,
    month: &str,
    shift_dates: &[String],
) -> MonthModel {
    let in_month = |d: &str| d.len() >= 7 && &d[..7] == month;
    let mut by: HashMap<&str, HashMap<i64, &EntryInput>> = HashMap::new();
    let mut set: BTreeSet<String> = BTreeSet::new();
    for e in entries.iter().filter(|e| !e.date.is_empty() && in_month(&e.date)) {
        by.entry(e.date.as_str()).or_default().insert(e.employee_id, e);
        set.insert(e.date.clone());
    }
    // Ở bản gốc, dòng quầy bù cũng là một entry nên ngày của nó luôn được tính.
    for (d, _) in counter.iter().filter(|(d, _)| in_month(d)) {
        set.insert(d.clone());
    }
    for d in shift_dates.iter().filter(|d| in_month(d)) {
        set.insert(d.clone());
    }
    let dates: Vec<String> = set.into_iter().collect();

    let reviews_of = |e: &EntryInput| Reviews {
        crm: n(e.review_crm),
        zalo: n(e.review_zalo),
        qr: n(e.review_qr),
        legacy: n(e.review_legacy),
    };

    let (bt, dt, rate, ex) = (cfg.branch_target, cfg.review_target, cfg.penalty_rate, cfg.exclude_nobill);
    let emps: Vec<EmpRef> = cfg
        .employees
        .iter()
        .filter(|m| {
            m.active
                || dates.iter().any(|d| {
                    by.get(d.as_str()).and_then(|r| r.get(&m.id)).is_some_and(|e| {
                        n(e.bill) != 0 || n(e.tt) != 0 || reviews_of(e).total() != 0
                    })
                })
        })
        .map(|m| EmpRef { id: m.id, name: m.name.clone(), target: m.target, active: m.active })
        .collect();

    let empty = EntryInput::default();
    let mut days: BTreeMap<String, Day> = BTreeMap::new();
    for d in &dates {
        let mut row = BTreeMap::new();
        let (mut tb, mut tbe, mut tnb, mut tt) = (0, 0, 0, 0);
        let mut rv = Reviews::default();
        for m in &emps {
            let e = by.get(d.as_str()).and_then(|r| r.get(&m.id)).copied().unwrap_or(&empty);
            let (b, t, nb) = (n(e.bill), n(e.tt), n(e.nobill));
            let g = reviews_of(e);
            let eb = if ex { (b - nb).max(0) } else { b };
            row.insert(
                m.id,
                EmpDay {
                    bill: b,
                    nb,
                    reason: e.reason.clone(),
                    base: eb,
                    tt: t,
                    reviews: g,
                    review: g.total(),
                    pct: pct(t, eb),
                    review_pct: pct(g.total(), eb),
                    source_pct: g.pcts(eb),
                    entered: e.bill.is_some(),
                },
            );
            tb += b;
            tbe += eb;
            tnb += nb;
            tt += t;
            rv.add(&g);
        }
        let c = counter.get(d).copied().unwrap_or_default();
        let qb = n(c.tt);
        let qg = Reviews { crm: n(c.review_crm), zalo: n(c.review_zalo), qr: n(c.review_qr), legacy: 0 };
        rv.add(&qg);
        let tot_pct = pct(tt + qb, tbe);
        days.insert(
            d.clone(),
            Day {
                emp: row,
                qb,
                qb_pct: pct(qb, tbe),
                qb_reviews: qg,
                tot_bill: tb,
                tot_base: tbe,
                tot_nb: tnb,
                emp_tt: tt,
                tot_tt: tt + qb,
                reviews: rv,
                tot_review: rv.total(),
                tot_pct,
                review_pct: pct(rv.total(), tbe),
                source_pct: rv.pcts(tbe),
                short: tot_pct.map(|p| (bt - p).max(0)),
            },
        );
    }

    let mut emp_tot = BTreeMap::new();
    let (mut tb, mut tbe, mut tnb, mut tt, mut qb_sum, mut pen) = (0, 0, 0, 0, 0, 0);
    let mut rv = Reviews::default();
    for m in &emps {
        let (mut b, mut nb, mut base, mut t) = (0, 0, 0, 0);
        let mut g = Reviews::default();
        for d in &dates {
            let r = &days[d].emp[&m.id];
            b += r.bill;
            nb += r.nb;
            base += r.base;
            t += r.tt;
            g.add(&r.reviews);
        }
        let p = pct(t, base);
        let need = if base > 0 { (min_needed(base, m.target) - t).max(0) } else { 0 };
        let penalty = match cfg.penalty_mode {
            PenaltyMode::Pct => p.map_or(0, |p| (m.target - p).max(0) * rate),
            PenaltyMode::Tt => need * rate,
        };
        emp_tot.insert(
            m.id,
            EmpTotal {
                bill: b,
                nb,
                base,
                tt: t,
                reviews: g,
                review: g.total(),
                pct: p,
                review_pct: pct(g.total(), base),
                source_pct: g.pcts(base),
                target: m.target,
                status: status(p, m.target),
                need,
                penalty,
            },
        );
        tb += b;
        tbe += base;
        tnb += nb;
        tt += t;
        rv.add(&g);
        pen += penalty;
    }
    let mut qg = Reviews::default();
    for d in &dates {
        qb_sum += days[d].qb;
        qg.add(&days[d].qb_reviews);
    }
    rv.add(&qg);
    let tot_pct = pct(tt + qb_sum, tbe);
    let total = Total {
        emp: emp_tot,
        qb: qb_sum,
        qb_reviews: qg,
        tot_bill: tb,
        tot_base: tbe,
        tot_nb: tnb,
        tot_tt: tt + qb_sum,
        emp_tt: tt,
        reviews: rv,
        tot_review: rv.total(),
        tot_pct,
        qb_pct: pct(qb_sum, tbe),
        review_pct: pct(rv.total(), tbe),
        source_pct: rv.pcts(tbe),
        short: tot_pct.map(|p| (bt - p).max(0)),
        penalty: pen,
    };
    MonthModel { month: month.to_string(), dates, emps, days, total, bt, dt, rate, penalty_mode: cfg.penalty_mode, ex }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_and_status_match_legacy() {
        assert_eq!(pct(1, 8), Some(13)); // 12.5 -> 13 như Math.round
        assert_eq!(pct(5, 0), None);
        assert_eq!(min_needed(8, 90), 8); // ceil(89.5 * 8 / 100) = ceil(7.16)
        assert_eq!(status(Some(85), 95), Status::Warn);
        assert_eq!(status(Some(84), 95), Status::Bad);
        assert_eq!(status(Some(95), 95), Status::Ok);
        assert_eq!(status(None, 95), Status::None);
        let r = Reviews { crm: 1, zalo: 0, qr: 5, legacy: 2 };
        assert_eq!(r.pcts(8), SourcePct { crm: Some(13), zalo: Some(0), qr: Some(63) });
        assert_eq!(r.pcts(0), SourcePct::default());
    }
}
