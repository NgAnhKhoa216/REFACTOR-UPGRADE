// Lớp gọi backend Rust. Kiểu dữ liệu khớp với serde (camelCase) trong crates/core.
// Giao diện KHÔNG tự tính KPI: mọi số liệu đến từ backend.
import { invoke } from '@tauri-apps/api/core';

export type Status = 'none' | 'ok' | 'warn' | 'bad';
export type ShiftStatus = 'none' | 'open' | 'closed';

export interface Reviews { crm: number; zalo: number; qr: number; legacy: number }
/** Tỷ lệ đánh giá từng nguồn trên bill tính %, do backend tính. */
export interface SourcePct { crm: number | null; zalo: number | null; qr: number | null }

export interface AppInfo {
  version: string; dbPath: string; backupDir: string; schemaVersion: number; hasManager: boolean;
  branchName: string; startupWarnings: string[]; backupKeep: number; backupAutoDaily: boolean;
}
export interface Manager { id: number; name: string }
export interface ManagerInfo extends Manager { active: boolean }

export interface Employee {
  id: number; legacyId: string | null; name: string; active: boolean; sortOrder: number; note: string;
  createdAt: string; deactivatedAt: string | null; target: number; targetExplicit: boolean;
}
/** pct: mỗi điểm % thiếu (bản gốc); tt: mỗi TT còn thiếu. */
export type PenaltyMode = 'pct' | 'tt';
export interface BranchSettings { branchTarget: number; reviewTarget: number; penaltyRate: number; penaltyMode: PenaltyMode; excludeNobill: boolean }
export interface MonthSettings { month: string; settings: BranchSettings; explicit: boolean }

export interface Shift {
  workDate: string; status: ShiftStatus; openedAt: string | null; openedBy: string | null;
  closedAt: string | null; closedBy: string | null; imported: boolean;
}
export interface ShiftEvent { action: 'open' | 'close' | 'reopen'; at: string; byName: string | null; reason: string | null }

export interface EntryValues {
  bill: number | null; tt: number | null; reviewCrm: number | null; reviewZalo: number | null;
  reviewQr: number | null; nobill: number | null; reason: string;
}
export interface StoredEntry extends EntryValues {
  workDate: string; employeeId: number; reviewLegacy: number | null; legacyFlags: string; updatedAt: string; updatedBy: string | null;
}
export interface CounterValues { tt: number | null; reviewCrm: number | null; reviewZalo: number | null; reviewQr: number | null; note: string }
export interface CounterEntry extends CounterValues { workDate: string; updatedAt: string; updatedBy: string | null }

export interface Day {
  qb: number; qbPct: number | null; qbReviews: Reviews; totBill: number; totBase: number; totNb: number; empTt: number; totTt: number;
  reviews: Reviews; totReview: number; totPct: number | null; reviewPct: number | null; sourcePct: SourcePct; short: number | null;
}
export interface SheetRow {
  employeeId: number; name: string; active: boolean; target: number; values: EntryValues; reviewLegacy: number | null;
  legacyFlags: string; updatedAt: string | null; entered: boolean; dayPct: number | null; dayStatus: Status; dayNeed: number;
  dayReviewPct: number | null; monthPct: number | null; monthStatus: Status; anomalies: string[];
}
export interface DaySheet {
  date: string; weekday: string; shift: Shift; settings: BranchSettings; rows: SheetRow[]; counter: CounterEntry | null;
  day: Day | null; enteredCount: number; missing: string[]; achievedCount: number; below: string[]; noReason: string[]; anomalyCount: number;
}

export interface EmpDay {
  bill: number; nb: number; reason: string; base: number; tt: number; reviews: Reviews; review: number;
  pct: number | null; reviewPct: number | null; sourcePct: SourcePct; entered: boolean;
}
export interface MonthDay extends Day { emp: Record<string, EmpDay> }
export interface EmpTotal {
  bill: number; nb: number; base: number; tt: number; reviews: Reviews; review: number; pct: number | null;
  reviewPct: number | null; sourcePct: SourcePct; target: number; status: Status; need: number; penalty: number;
}
export interface MonthModel {
  month: string; dates: string[]; emps: { id: number; name: string; target: number; active: boolean }[];
  days: Record<string, MonthDay>;
  total: {
    emp: Record<string, EmpTotal>; qb: number; qbReviews: Reviews; totBill: number; totBase: number; totNb: number; totTt: number; empTt: number;
    reviews: Reviews; totReview: number; totPct: number | null; qbPct: number | null; reviewPct: number | null; sourcePct: SourcePct; short: number | null; penalty: number;
  };
  bt: number; dt: number; rate: number; penaltyMode: PenaltyMode; ex: boolean;
}

export interface RangeEmp {
  id: number; name: string; active: boolean; target: number; bill: number; nb: number; base: number; tt: number;
  reviews: Reviews; review: number; pct: number | null; reviewPct: number | null; sourcePct: SourcePct; status: Status; need: number; penalty: number;
}
export interface RangeDay {
  date: string; totBill: number; totBase: number; totNb: number; empTt: number; qb: number; qbReviews: Reviews; totTt: number; reviews: Reviews;
  totReview: number; totPct: number | null; reviewPct: number | null; sourcePct: SourcePct; branchTarget: number; shiftStatus: ShiftStatus;
}
export interface RangeSummary {
  from: string; to: string; months: string[]; days: RangeDay[]; emps: RangeEmp[]; totBill: number; totBase: number; totNb: number;
  empTt: number; qb: number; qbReviews: Reviews; totTt: number; reviews: Reviews; totReview: number; totPct: number | null; reviewPct: number | null;
  sourcePct: SourcePct; branchTarget: number; reviewTarget: number; penaltyRate: number; penaltyMode: PenaltyMode; penalty: number; achieved: number; notAchieved: number;
}

export interface BackupRecord {
  id: number; createdAt: string; filePath: string; fileName: string; sizeBytes: number | null; kind: string; status: string;
  error: string | null; schemaVersion: number | null; exists: boolean;
}
export interface BackupInfo {
  path: string; valid: boolean; problem: string | null; sizeBytes: number; modifiedAt: string | null; schemaVersion: number;
  employees: number; entries: number; shifts: number; firstDate: string | null; lastDate: string | null; lastBackupAt: string | null;
}
export interface ImportReport {
  employees: number; shifts: number; entries: number; counterEntries: number; months: string[]; verifiedMonths: string[];
  warnings: string[]; mismatches: string[]; orphanEntries: unknown[]; committed: boolean; safetyBackup: string | null;
}
export type ReportKind = 'daily' | 'employees' | 'detail' | 'reviews';

const call = <T>(cmd: string, args?: Record<string, unknown>) => invoke<T>(cmd, args);

export const api = {
  appInfo: () => call<AppInfo>('app_info'),
  setBranchName: (name: string) => call<void>('set_branch_name', { name }),

  managerList: () => call<ManagerInfo[]>('manager_list'),
  managerSetupFirst: (name: string, pin: string) => call<Manager>('manager_setup_first', { name, pin }),
  managerUnlock: (managerId: number, pin: string) => call<Manager>('manager_unlock', { managerId, pin }),
  managerLock: () => call<void>('manager_lock'),
  managerSession: () => call<Manager | null>('manager_session'),
  managerAdd: (name: string, pin: string) => call<Manager>('manager_add', { name, pin }),
  managerChangePin: (newPin: string) => call<void>('manager_change_pin', { newPin }),
  managerSetActive: (id: number, active: boolean) => call<void>('manager_set_active', { id, active }),

  employees: (month: string) => call<Employee[]>('employees_list', { month }),
  employeeAdd: (name: string, note: string, target: number, month: string) => call('employee_add', { input: { name, note }, target, month }),
  employeeUpdate: (id: number, name: string, note: string) => call('employee_update', { id, input: { name, note } }),
  employeeSetActive: (id: number, active: boolean) => call('employee_set_active', { id, active }),
  employeesReorder: (ids: number[]) => call<void>('employees_reorder', { ids }),

  settingsMonth: (month: string) => call<MonthSettings>('settings_month', { month }),
  settingsSetMonth: (month: string, value: BranchSettings) => call<MonthSettings>('settings_set_month', { month, value }),
  targetsSetMonth: (month: string, items: { employeeId: number; target: number }[]) => call<void>('targets_set_month', { month, items }),

  shiftsMonth: (month: string) => call<Shift[]>('shifts_month', { month }),
  shiftEvents: (date: string) => call<ShiftEvent[]>('shift_events', { date }),
  shiftOpen: (date: string, by: string) => call<Shift>('shift_open', { date, by }),
  shiftClose: (date: string, by: string) => call<Shift>('shift_close', { date, by }),
  shiftReopen: (date: string, reason: string) => call<Shift>('shift_reopen', { date, reason }),

  daySheet: (date: string) => call<DaySheet>('day_sheet', { date }),
  entrySave: (date: string, employeeId: number, values: EntryValues, by: string) => call<StoredEntry | null>('entry_save', { date, employeeId, values, by }),
  counterSave: (date: string, values: CounterValues, by: string) => call<CounterEntry | null>('counter_save', { date, values, by }),

  monthModel: (month: string) => call<MonthModel>('month_model', { month }),
  rangeSummary: (from: string, to: string) => call<RangeSummary>('range_summary', { from, to }),

  backups: () => call<BackupRecord[]>('backups_list'),
  backupCreate: (dir: string | null, name: string | null) => call<BackupRecord>('backup_create', { dir, name }),
  backupInspect: (path: string) => call<BackupInfo>('backup_inspect', { path }),
  backupRestore: (path: string) => call<{ safetyBackup: BackupRecord; restored: BackupInfo }>('backup_restore', { path }),
  backupSetPolicy: (autoDaily: boolean, keep: number) => call<number>('backup_set_policy', { autoDaily, keep }),

  importPreview: (path: string) => call<ImportReport>('import_preview', { path }),
  importRun: (path: string) => call<ImportReport>('import_run', { path }),
  exportReport: (kinds: ReportKind[], from: string, to: string, employeeId: number | null, path: string) =>
    call<void>('export_report', { kinds, from, to, employeeId, path }),
  exportJson: (path: string) => call<void>('export_json', { path }),
};

export function errText(e: unknown): string {
  return typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e);
}
