import * as React from 'react';
import { api, type BranchSettings, type ManagerInfo } from '@/lib/api';
import { useApp, useRun } from '@/app';
import { PageHeader } from '@/shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { fmtMonth, monthOf, todayKey } from '@/lib/format';

export function SettingsPage() {
  const app = useApp();
  const run = useRun();
  const [month, setMonth] = React.useState(monthOf(todayKey()));
  const [form, setForm] = React.useState<Record<keyof BranchSettings, string> | null>(null);
  const [exclude, setExclude] = React.useState(false);
  const [explicit, setExplicit] = React.useState(false);
  const [branch, setBranch] = React.useState(app.info.branchName);
  const [managers, setManagers] = React.useState<ManagerInfo[]>([]);
  const [newMgr, setNewMgr] = React.useState({ name: '', pin: '' });
  const [newPin, setNewPin] = React.useState('');

  React.useEffect(() => {
    api.settingsMonth(month).then((s) => {
      setForm({ branchTarget: String(s.settings.branchTarget), reviewTarget: String(s.settings.reviewTarget), penaltyRate: String(s.settings.penaltyRate), penaltyMode: s.settings.penaltyMode, excludeNobill: '' });
      setExclude(s.settings.excludeNobill);
      setExplicit(s.explicit);
    });
  }, [month, app.dataVersion]);
  const loadManagers = React.useCallback(() => api.managerList().then(setManagers), []);
  React.useEffect(() => void loadManagers(), [loadManagers]);

  const guard = async <T,>(fn: () => Promise<T>, ok: string) => ((await app.requireManager()) ? run(fn, ok) : undefined);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Cài đặt" desc="Các thay đổi cần quyền quản lý." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Target và mức phạt theo tháng</CardTitle>
            {explicit ? <Badge tone="accent">Đã cấu hình riêng</Badge> : <Badge>Kế thừa tháng trước</Badge>}
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted">Áp dụng cho {fmtMonth(month).toLowerCase()} và các tháng sau chưa cấu hình riêng. Không thay đổi số liệu các tháng trước.</p>
            <Field label="Tháng"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" /></Field>
            {form && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Target TT chi nhánh (%)"><Input inputMode="numeric" value={form.branchTarget} onChange={(e) => setForm({ ...form, branchTarget: e.target.value })} /></Field>
                <Field label="Target đánh giá (%)"><Input inputMode="numeric" value={form.reviewTarget} onChange={(e) => setForm({ ...form, reviewTarget: e.target.value })} /></Field>
                <Field label="Phạt mỗi 1% thiếu so với Target (đ)"><Input inputMode="numeric" value={form.penaltyRate} onChange={(e) => setForm({ ...form, penaltyRate: e.target.value })} /></Field>
                <p className="col-span-2 text-xs text-muted">
                  Phạt = số % thiếu so với Target TT của nhân viên × mức phạt, tính trên lũy kế tháng. Ví dụ Target 95%, đạt 90%, thiếu 5%, mức 50.000 đ thì phạt 250.000 đ.
                </p>
                {form.penaltyMode === 'tt' && (
                  <p className="col-span-2 rounded-md bg-warn-soft px-3 py-2 text-xs text-warn">
                    Tháng này đang lưu cách phạt theo số TT thiếu (bản 0.2.0). Bấm "Lưu cài đặt tháng" để chuyển về phạt theo % thiếu.
                  </p>
                )}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={exclude} onChange={(e) => setExclude(e.target.checked)} />Trừ bill BH không lấy TT khỏi số bill khi tính %</label>
            <div>
              <Button disabled={!form} onClick={() => form && guard(() => api.settingsSetMonth(month, {
                branchTarget: Number(form.branchTarget), reviewTarget: Number(form.reviewTarget), penaltyRate: Number(form.penaltyRate), penaltyMode: 'pct', excludeNobill: exclude,
              }), `Đã lưu cài đặt ${fmtMonth(month).toLowerCase()}.`).then((r) => r && (setExplicit(true), app.bump()))}>Lưu cài đặt tháng</Button>
            </div>
            <p className="text-xs text-muted">Target TT từng nhân viên được giao ở mục Quản lý nhân viên.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Chi nhánh & giao diện</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-end gap-2">
              <Field label="Tên chi nhánh" className="flex-1"><Input value={branch} onChange={(e) => setBranch(e.target.value)} /></Field>
              <Button variant="outline" onClick={() => guard(() => api.setBranchName(branch), 'Đã lưu tên chi nhánh.').then(() => app.refreshInfo())}>Lưu</Button>
            </div>
            <div className="flex items-center gap-2 text-sm">
              Giao diện:
              <Button size="sm" variant={app.theme === 'light' ? 'default' : 'outline'} onClick={() => app.setTheme('light')}>Sáng</Button>
              <Button size="sm" variant={app.theme === 'dark' ? 'default' : 'outline'} onClick={() => app.setTheme('dark')}>Tối</Button>
            </div>
            <p className="text-xs text-muted">Sao lưu tự động cấu hình ở mục Sao lưu & Phục hồi.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Tài khoản quản lý</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <ul className="flex flex-col gap-1">
              {managers.map((m) => (
                <li key={m.id} className="flex items-center justify-between rounded-md bg-surface-2 px-3 py-1.5">
                  <span>{m.name} {!m.active && <Badge>Đã khóa</Badge>}</span>
                  <Button size="sm" variant="ghost" onClick={() => guard(() => api.managerSetActive(m.id, !m.active), m.active ? 'Đã khóa tài khoản.' : 'Đã mở tài khoản.').then(loadManagers)}>
                    {m.active ? 'Khóa' : 'Mở'}
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex items-end gap-2">
              <Field label="Thêm quản lý"><Input placeholder="Tên" value={newMgr.name} onChange={(e) => setNewMgr({ ...newMgr, name: e.target.value })} /></Field>
              <Field label="PIN"><Input type="password" inputMode="numeric" className="w-28" value={newMgr.pin} onChange={(e) => setNewMgr({ ...newMgr, pin: e.target.value })} /></Field>
              <Button variant="outline" onClick={() => guard(() => api.managerAdd(newMgr.name, newMgr.pin), 'Đã thêm quản lý.').then((r) => r && (setNewMgr({ name: '', pin: '' }), loadManagers()))}>Thêm</Button>
            </div>
            <div className="flex items-end gap-2">
              <Field label="Đổi PIN của tôi"><Input type="password" inputMode="numeric" className="w-40" value={newPin} onChange={(e) => setNewPin(e.target.value)} /></Field>
              <Button variant="outline" onClick={() => guard(() => api.managerChangePin(newPin), 'Đã đổi PIN.').then((r) => r !== undefined && setNewPin(''))}>Đổi PIN</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Thông tin phần mềm</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            <span>Phiên bản: <b>{app.info.version}</b></span>
            <span>Phiên bản dữ liệu: <b>{app.info.schemaVersion}</b></span>
            <span className="break-all">Database: <code className="text-xs">{app.info.dbPath}</code></span>
            <span className="break-all">Thư mục sao lưu: <code className="text-xs">{app.info.backupDir}</code></span>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
