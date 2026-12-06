import * as React from 'react';
import { History, Pencil, Plus, RotateCcw, UserX } from 'lucide-react';
import { ask } from '@tauri-apps/plugin-dialog';
import { api, type Employee, type EmpTotal } from '@/lib/api';
import { useApp, useRun } from '@/app';
import { PageHeader } from '@/shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { P, addMonths, fmtMonth, fmtVnd, monthOf, statusText, todayKey } from '@/lib/format';
import { cn } from '@/lib/utils';

export function EmployeesPage() {
  const app = useApp();
  const run = useRun();
  const [month, setMonth] = React.useState(monthOf(todayKey()));
  const [list, setList] = React.useState<Employee[]>([]);
  const [targets, setTargets] = React.useState<Record<number, string>>({});
  const [edit, setEdit] = React.useState<Employee | 'new' | null>(null);
  const [hist, setHist] = React.useState<Employee | null>(null);
  const [showInactive, setShowInactive] = React.useState(true);

  const load = React.useCallback(() => {
    api.employees(month).then((l) => {
      setList(l);
      setTargets(Object.fromEntries(l.map((e) => [e.id, String(e.target)])));
    });
  }, [month]);
  React.useEffect(load, [load, app.dataVersion]);

  const changed = list.filter((e) => targets[e.id] !== String(e.target));
  const invalid = changed.some((e) => !/^\d+$/.test(targets[e.id]) || +targets[e.id] < 1 || +targets[e.id] > 200);

  const saveTargets = async () => {
    if (!(await app.requireManager())) return;
    const ok = await run(() => api.targetsSetMonth(month, changed.map((e) => ({ employeeId: e.id, target: Number(targets[e.id]) }))), `Đã giao Target ${fmtMonth(month).toLowerCase()}.`);
    if (ok !== undefined) { app.bump(); load(); }
  };
  const setActive = async (e: Employee, active: boolean) => {
    if (!(await app.requireManager())) return;
    if (!active && !(await ask(`Ngừng hoạt động ${e.name}? Lịch sử số liệu vẫn được giữ.`, { title: 'Xác nhận', kind: 'warning' }))) return;
    if ((await run(() => api.employeeSetActive(e.id, active), active ? `Đã khôi phục ${e.name}.` : `${e.name} đã ngừng hoạt động.`)) !== undefined) { app.bump(); load(); }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Quản lý nhân viên" desc="Target TT do quản lý giao theo từng tháng, không áp ngược cho tháng trước. Nhân viên nghỉ việc chỉ ngừng hoạt động, không xóa lịch sử.">
        <Field label="Tháng giao Target"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" /></Field>
        <Button variant="outline" onClick={async () => (await app.requireManager()) && setEdit('new')}><Plus />Thêm nhân viên</Button>
      </PageHeader>
      <Card>
        <CardHeader>
          <CardTitle>Danh sách ({list.filter((e) => e.active).length} đang làm)</CardTitle>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />Hiện người đã nghỉ</label>
            <Button size="sm" disabled={!changed.length || invalid} onClick={saveTargets}>Lưu Target {fmtMonth(month).toLowerCase()} ({changed.length})</Button>
          </div>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y bg-surface-2 text-left text-xs text-muted">
                <th className="w-10 px-3 py-2 text-center font-medium">STT</th><th className="font-medium">Nhân viên</th><th className="font-medium">Trạng thái</th>
                <th className="w-48 font-medium">Target TT {fmtMonth(month).toLowerCase()}</th><th className="px-4 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {list.filter((e) => showInactive || e.active).map((e, i) => (
                <tr key={e.id} className={cn('border-b border-border-soft', !e.active && 'text-muted')}>
                  <td className="num px-3 py-2 text-center">{i + 1}</td>
                  <td><div className="font-medium">{e.name}</div>{e.note && <div className="text-xs text-muted">{e.note}</div>}</td>
                  <td>{e.active ? <Badge tone="ok">Đang làm</Badge> : <Badge>Ngừng hoạt động</Badge>}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <Input inputMode="numeric" className={cn('num h-8 w-20 text-right', targets[e.id] !== String(e.target) && 'border-accent')} value={targets[e.id] ?? ''} onChange={(ev) => setTargets((t) => ({ ...t, [e.id]: ev.target.value }))} />
                      <span className="text-xs text-muted">{e.targetExplicit ? '%' : '% (kế thừa)'}</span>
                    </div>
                  </td>
                  <td className="px-4">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" title="Lịch sử KPI" onClick={() => setHist(e)}><History /></Button>
                      <Button size="sm" variant="ghost" title="Sửa" onClick={async () => (await app.requireManager()) && setEdit(e)}><Pencil /></Button>
                      {e.active
                        ? <Button size="sm" variant="ghost" title="Ngừng hoạt động" onClick={() => setActive(e, false)}><UserX /></Button>
                        : <Button size="sm" variant="ghost" title="Khôi phục" onClick={() => setActive(e, true)}><RotateCcw /></Button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={5} className="py-10 text-center text-muted">Chưa có nhân viên. Bấm "Thêm nhân viên".</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
      {edit && <EditDialog emp={edit === 'new' ? null : edit} month={month} onClose={() => setEdit(null)} onDone={() => { setEdit(null); app.bump(); load(); }} />}
      {hist && <HistoryDialog emp={hist} onClose={() => setHist(null)} />}
    </div>
  );
}

function EditDialog({ emp, month, onClose, onDone }: { emp: Employee | null; month: string; onClose: () => void; onDone: () => void }) {
  const run = useRun();
  const [name, setName] = React.useState(emp?.name ?? '');
  const [note, setNote] = React.useState(emp?.note ?? '');
  const [target, setTarget] = React.useState('95');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = emp
      ? await run(() => api.employeeUpdate(emp.id, name, note), 'Đã lưu thông tin nhân viên.')
      : await run(() => api.employeeAdd(name, note, Number(target), month), `Đã thêm ${name}.`);
    if (r !== undefined) onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={emp ? `Sửa ${emp.name}` : 'Thêm nhân viên'}>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Tên nhân viên"><Input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Ghi chú"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {!emp && <Field label={`Target TT từ ${fmtMonth(month).toLowerCase()} (%)`}><Input inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} className="w-28" /></Field>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
            <Button type="submit" disabled={!name.trim()}>Lưu</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ emp, onClose }: { emp: Employee; onClose: () => void }) {
  const [rows, setRows] = React.useState<{ month: string; t: EmpTotal | null }[] | null>(null);
  React.useEffect(() => {
    const cur = monthOf(todayKey());
    const months = Array.from({ length: 12 }, (_, i) => addMonths(cur, -i));
    Promise.all(months.map((m) => api.monthModel(m).then((x) => ({ month: m, t: x.total.emp[String(emp.id)] ?? null })))).then(setRows);
  }, [emp.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Lịch sử KPI · ${emp.name}`} description="12 tháng gần nhất, tính từ dữ liệu đã lưu." className="w-[760px]">
        {!rows ? <p className="text-muted">Đang tải…</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-right text-xs text-muted"><th className="py-1.5 text-left font-medium">Tháng</th><th className="font-medium">Bill</th><th className="font-medium">TT</th><th className="font-medium">Tỷ lệ</th><th className="font-medium">Target</th><th className="font-medium">CRM</th><th className="font-medium">Zalo</th><th className="font-medium">QR</th><th className="font-medium">Phạt</th></tr></thead>
            <tbody>
              {rows.filter((r) => r.t && r.t.bill + r.t.tt + r.t.review > 0).map(({ month, t }) => (
                <tr key={month} className="border-b border-border-soft text-right">
                  <td className="py-1.5 text-left">{fmtMonth(month)}</td><td className="num">{t!.bill}</td><td className="num">{t!.tt}</td>
                  <td className={cn('num font-semibold', statusText[t!.status])}>{P(t!.pct)}</td><td className="num">{t!.target}%</td>
                  <td className="num">{t!.reviews.crm}</td><td className="num">{t!.reviews.zalo}</td><td className="num">{t!.reviews.qr}</td><td className="num">{fmtVnd(t!.penalty)}</td>
                </tr>
              ))}
              {rows.every((r) => !r.t || r.t.bill + r.t.tt + r.t.review === 0) && <tr><td colSpan={9} className="py-6 text-center text-muted">Chưa có số liệu.</td></tr>}
            </tbody>
          </table>
        )}
      </DialogContent>
    </Dialog>
  );
}
