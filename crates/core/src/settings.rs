//! Cài đặt chi nhánh và Target giao theo tháng.
//!
//! Target và cấu hình được lưu theo tháng, không áp ngược: tháng chưa được giao
//! dùng giá trị của tháng gần nhất trước đó, chưa có thì dùng mặc định của bản gốc.

use crate::calc::PenaltyMode;
use crate::{check_month, invalid, Result, Store};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

/// Mặc định của bản HTML (`cfg()` / `Calc.compute`).
pub const DEFAULT_BRANCH_TARGET: i64 = 85;
pub const DEFAULT_REVIEW_TARGET: i64 = 30;
pub const DEFAULT_PENALTY_RATE: i64 = 50_000;
pub const DEFAULT_EMP_TARGET: i64 = 95;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BranchSettings {
    pub branch_target: i64,
    pub review_target: i64,
    pub penalty_rate: i64,
    /// Cách phạt; file/lệnh cũ không gửi trường này thì là `pct` như bản gốc
    #[serde(default)]
    pub penalty_mode: PenaltyMode,
    pub exclude_nobill: bool,
}

impl Default for BranchSettings {
    fn default() -> Self {
        BranchSettings {
            branch_target: DEFAULT_BRANCH_TARGET,
            review_target: DEFAULT_REVIEW_TARGET,
            penalty_rate: DEFAULT_PENALTY_RATE,
            penalty_mode: PenaltyMode::Pct,
            exclude_nobill: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthSettings {
    pub month: String,
    pub settings: BranchSettings,
    /// true nếu tháng này đã được cấu hình riêng; false là đang kế thừa tháng trước/mặc định
    pub explicit: bool,
}

pub fn get_app(s: &Store, key: &str) -> Result<Option<String>> {
    Ok(s.conn
        .query_row("SELECT value FROM app_settings WHERE key = ?1", [key], |r| r.get(0))
        .optional()?)
}

pub fn set_app(s: &Store, key: &str, value: &str) -> Result<()> {
    s.conn.execute(
        "INSERT INTO app_settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn branch_for_month(s: &Store, month: &str) -> Result<MonthSettings> {
    check_month(month)?;
    let row = s
        .conn
        .query_row(
            "SELECT month, branch_target, review_target, penalty_rate, exclude_nobill, penalty_mode FROM branch_settings
             WHERE month <= ?1 ORDER BY month DESC LIMIT 1",
            [month],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    BranchSettings {
                        branch_target: r.get(1)?,
                        review_target: r.get(2)?,
                        penalty_rate: r.get(3)?,
                        exclude_nobill: r.get::<_, i64>(4)? == 1,
                        penalty_mode: PenaltyMode::parse(&r.get::<_, String>(5)?),
                    },
                ))
            },
        )
        .optional()?;
    Ok(match row {
        Some((m, settings)) => MonthSettings { explicit: m == month, month: month.into(), settings },
        None => MonthSettings { month: month.into(), settings: BranchSettings::default(), explicit: false },
    })
}

pub fn validate_branch(b: &BranchSettings) -> Result<()> {
    if !(1..=200).contains(&b.branch_target) {
        return invalid("Target TT chi nhánh phải từ 1 đến 200%.");
    }
    if !(1..=200).contains(&b.review_target) {
        return invalid("Target đánh giá phải từ 1 đến 200%.");
    }
    if b.penalty_rate < 0 {
        return invalid("Mức phạt không được âm.");
    }
    Ok(())
}

pub fn set_branch_for_month(s: &Store, month: &str, b: &BranchSettings) -> Result<()> {
    check_month(month)?;
    validate_branch(b)?;
    s.conn.execute(
        "INSERT INTO branch_settings(month, branch_target, review_target, penalty_rate, exclude_nobill, penalty_mode)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(month) DO UPDATE SET branch_target = excluded.branch_target, review_target = excluded.review_target,
           penalty_rate = excluded.penalty_rate, exclude_nobill = excluded.exclude_nobill, penalty_mode = excluded.penalty_mode",
        params![month, b.branch_target, b.review_target, b.penalty_rate, b.exclude_nobill as i64, b.penalty_mode.as_str()],
    )?;
    Ok(())
}

/// Target TT của một nhân viên trong tháng (kế thừa tháng gần nhất trước đó).
pub fn emp_target(s: &Store, employee_id: i64, month: &str) -> Result<(i64, bool)> {
    let row: Option<(String, i64)> = s
        .conn
        .query_row(
            "SELECT month, tt_target FROM employee_targets WHERE employee_id = ?1 AND month <= ?2
             ORDER BY month DESC LIMIT 1",
            params![employee_id, month],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    Ok(match row {
        Some((m, t)) => (t, m == month),
        None => (DEFAULT_EMP_TARGET, false),
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetAssign {
    pub employee_id: i64,
    pub target: i64,
}

/// Giao Target TT cho tháng. Chỉ ảnh hưởng tháng này và các tháng sau chưa được giao riêng.
pub fn set_targets_for_month(s: &mut Store, month: &str, items: &[TargetAssign]) -> Result<()> {
    check_month(month)?;
    for it in items {
        if !(1..=200).contains(&it.target) {
            return invalid("Target TT cá nhân phải từ 1 đến 200%.");
        }
    }
    let tx = s.conn.transaction()?;
    for it in items {
        tx.execute(
            "INSERT INTO employee_targets(employee_id, month, tt_target) VALUES (?1, ?2, ?3)
             ON CONFLICT(employee_id, month) DO UPDATE SET tt_target = excluded.tt_target",
            params![it.employee_id, month, it.target],
        )?;
    }
    tx.commit()?;
    Ok(())
}
