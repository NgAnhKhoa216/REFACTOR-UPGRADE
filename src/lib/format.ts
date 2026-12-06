import type { Status } from './api';

const pad = (n: number) => String(n).padStart(2, '0');

export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const monthOf = (date: string) => date.slice(0, 7);
export const fmtDate = (k: string) => `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}`;
export const fmtShort = (k: string) => `${k.slice(8, 10)}/${k.slice(5, 7)}`;
export const fmtMonth = (m: string) => `Tháng ${m.slice(5, 7)}/${m.slice(0, 4)}`;
export const P = (p: number | null | undefined) => (p == null ? '–' : `${p}%`);
export const fmtNum = (n: number) => n.toLocaleString('vi-VN');
export const fmtVnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`;

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '–' : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}
export function fmtBytes(n: number | null | undefined): string {
  if (n == null) return '–';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return [`${month}-01`, `${month}-${pad(last)}`];
}
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export const statusLabel: Record<Status, string> = { none: 'Chưa có bill', ok: 'Đạt', warn: 'Chưa đạt', bad: 'Chưa đạt' };
export const statusText: Record<Status, string> = { none: 'text-muted', ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' };

export const kindLabel: Record<string, string> = {
  manual: 'Thủ công',
  daily: 'Tự động hằng ngày',
  pre_migration: 'Trước nâng cấp dữ liệu',
  pre_update: 'Trước cập nhật phần mềm',
  pre_restore: 'Trước khi phục hồi',
  pre_import: 'Trước khi nhập dữ liệu cũ',
};

const WD = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export const weekdayOf = (k: string) => WD[new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)).getDay()];
