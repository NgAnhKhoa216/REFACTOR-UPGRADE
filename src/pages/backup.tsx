import * as React from 'react';
import { DatabaseBackup, FileJson, FolderOpen, History, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import { open as openDialog, save } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { api, errText, type BackupInfo, type BackupRecord, type ImportReport } from '@/lib/api';
import { useApp, useRun } from '@/app';
import { PageHeader } from '@/shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { fmtBytes, fmtDate, fmtTime, kindLabel } from '@/lib/format';

export function BackupPage() {
  const app = useApp();
  const run = useRun();
  const [list, setList] = React.useState<BackupRecord[]>([]);
  const [dir, setDir] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [restore, setRestore] = React.useState<BackupInfo | null>(null);
  const [imp, setImp] = React.useState<{ path: string; report: ImportReport } | null>(null);
  const [policy, setPolicy] = React.useState({ auto: app.info.backupAutoDaily, keep: String(app.info.backupKeep) });

  const load = React.useCallback(() => api.backups().then(setList), []);
  React.useEffect(() => void load(), [load, app.dataVersion]);

  const create = async () => {
    const r = await run(() => api.backupCreate(dir, name.trim() || null));
    if (r) {
      app.toast(`Sao lưu thành công: ${r.fileName} (${fmtBytes(r.sizeBytes)})`, 'ok');
      setName('');
    }
    load();
  };

  const pickRestore = async (path?: string) => {
    const p = path ?? (await openDialog({ multiple: false, filters: [{ name: 'Database', extensions: ['db', 'sqlite'] }] }));
    if (typeof p !== 'string') return;
    setRestore(await api.backupInspect(p));
  };

  const pickImport = async () => {
    const p = await openDialog({ multiple: false, filters: [{ name: 'JSON', extensions: ['json', 'txt'] }] });
    if (typeof p !== 'string') return;
    try {
      setImp({ path: p, report: await api.importPreview(p) });
    } catch (e) {
      app.toast(errText(e), 'bad');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Sao lưu & Phục hồi" desc={<>Database: <code className="text-xs">{app.info.dbPath}</code></>} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><DatabaseBackup className="size-4" />Sao lưu thủ công</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field label="Thư mục lưu">
              <div className="flex gap-2">
                <Input readOnly value={dir ?? `Mặc định: ${app.info.backupDir}`} className="text-muted" />
                <Button variant="outline" onClick={async () => { const d = await openDialog({ directory: true }); if (typeof d === 'string') setDir(d); }}>Chọn…</Button>
              </div>
            </Field>
            <Field label="Tên file (để trống để tự đặt theo ngày giờ)">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="vd: truoc-kiem-ke-thang-12" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button onClick={create}><DatabaseBackup />Sao lưu ngay (.db)</Button>
              <Button variant="outline" onClick={async () => {
                const p = await save({ defaultPath: `ttbill-du-lieu-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
                if (p) await run(() => api.exportJson(p), `Đã xuất JSON: ${p}`);
              }}><FileJson />Xuất JSON</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4" />Sao lưu tự động</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={policy.auto} onChange={(e) => setPolicy((p) => ({ ...p, auto: e.target.checked }))} />Tự động sao lưu mỗi ngày khi mở phần mềm</label>
            <p className="text-muted">Luôn tự sao lưu trước khi cập nhật phần mềm, nâng cấp dữ liệu, phục hồi và nhập dữ liệu cũ.</p>
            <div className="flex items-end gap-2">
              <Field label="Số bản tự động giữ lại"><Input inputMode="numeric" className="w-28" value={policy.keep} onChange={(e) => setPolicy((p) => ({ ...p, keep: e.target.value }))} /></Field>
              <Button variant="outline" onClick={async () => {
                if (!(await app.requireManager())) return;
                const removed = await run(() => api.backupSetPolicy(policy.auto, Number(policy.keep)));
                if (removed !== undefined) { app.toast(`Đã lưu chính sách sao lưu${removed ? `, xóa ${removed} bản quá hạn` : ''}.`, 'ok'); app.refreshInfo(); load(); }
              }}>Lưu cấu hình</Button>
            </div>
            <p className="text-xs text-muted">Bản sao lưu thủ công không bao giờ bị tự xóa.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><RotateCcw className="size-4" />Phục hồi dữ liệu</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p className="text-muted">Chọn file sao lưu .db. Phần mềm kiểm tra file trước, tự sao lưu dữ liệu hiện tại, rồi mới ghi đè. File không hợp lệ sẽ không được dùng.</p>
            <div><Button variant="outline" onClick={() => pickRestore()}><FolderOpen />Chọn file sao lưu…</Button></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Upload className="size-4" />Chuyển dữ liệu từ bản HTML</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p className="text-muted">Chọn file JSON xuất từ bản HTML "Theo dõi TT/Bill". Chỉ nhập được vào database chưa có dữ liệu. Trường "Đánh giá" cũ được giữ thành "chưa phân loại".</p>
            <div><Button variant="outline" onClick={pickImport}><FolderOpen />Chọn file JSON…</Button></div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4" />Lịch sử sao lưu</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto px-0 pb-0">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="border-y bg-surface-2 text-left text-xs text-muted">
              <th className="px-4 py-2 font-medium">Thời gian</th><th className="font-medium">Tên file</th><th className="font-medium">Loại</th>
              <th className="text-right font-medium">Dung lượng</th><th className="pl-4 font-medium">Trạng thái</th><th className="px-4 text-right font-medium">Thao tác</th>
            </tr></thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id} className="border-b border-border-soft">
                  <td className="num px-4 py-2">{fmtTime(b.createdAt)}</td>
                  <td><div>{b.fileName}</div><div className="max-w-[420px] truncate text-xs text-muted" title={b.filePath}>{b.filePath}</div></td>
                  <td>{kindLabel[b.kind] ?? b.kind}</td>
                  <td className="num text-right">{fmtBytes(b.sizeBytes)}</td>
                  <td className="pl-4">{b.status !== 'ok' ? <Badge tone="bad" title={b.error ?? ''}>Thất bại</Badge> : b.exists ? <Badge tone="ok">Thành công</Badge> : <Badge tone="warn">Không còn file</Badge>}</td>
                  <td className="px-4">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" disabled={!b.exists} onClick={() => pickRestore(b.filePath)}>Khôi phục</Button>
                      <Button size="sm" variant="ghost" disabled={!b.exists} onClick={() => revealItemInDir(b.filePath).catch((e) => app.toast(errText(e), 'bad'))}>Mở thư mục</Button>
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={6} className="py-8 text-center text-muted">Chưa có bản sao lưu.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {restore && <RestoreDialog info={restore} onClose={() => setRestore(null)} />}
      {imp && <ImportDialog path={imp.path} report={imp.report} onClose={() => setImp(null)} />}
    </div>
  );
}

function RestoreDialog({ info, onClose }: { info: BackupInfo; onClose: () => void }) {
  const app = useApp();
  const run = useRun();
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Phục hồi dữ liệu" description={info.path} className="w-[580px]">
        <div className="flex flex-col gap-3 text-sm">
          {!info.valid ? (
            <p className="rounded-md bg-bad-soft px-3 py-2 text-bad">File không hợp lệ: {info.problem}. Database hiện tại không bị thay đổi.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-surface-2 p-3">
                <span>Ngày tạo file: <b>{fmtTime(info.modifiedAt)}</b></span>
                <span>Dung lượng: <b>{fmtBytes(info.sizeBytes)}</b></span>
                <span>Nhân viên: <b>{info.employees}</b></span>
                <span>Ca làm việc: <b>{info.shifts}</b></span>
                <span>Dòng số liệu: <b>{info.entries}</b></span>
                <span>Phiên bản dữ liệu: <b>{info.schemaVersion}</b></span>
                <span className="col-span-2">Số liệu từ {info.firstDate ? fmtDate(info.firstDate) : '–'} đến {info.lastDate ? fmtDate(info.lastDate) : '–'}</span>
              </div>
              <p className="rounded-md bg-warn-soft px-3 py-2 text-warn">Toàn bộ dữ liệu hiện tại sẽ được thay bằng dữ liệu trong file này. Phần mềm tự sao lưu dữ liệu hiện tại trước khi ghi đè.</p>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Hủy</Button>
            {info.valid && (
              <Button variant="danger" disabled={busy} onClick={async () => {
                if (!(await app.requireManager())) return;
                setBusy(true);
                const r = await run(() => api.backupRestore(info.path));
                setBusy(false);
                if (r) {
                  app.toast(`Phục hồi thành công. Dữ liệu trước đó đã lưu tại ${r.safetyBackup.fileName}.`, 'ok');
                  app.bump();
                  await app.refreshInfo();
                  onClose();
                }
              }}>Xác nhận phục hồi</Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({ path, report, onClose }: { path: string; report: ImportReport; onClose: () => void }) {
  const app = useApp();
  const run = useRun();
  const [done, setDone] = React.useState<ImportReport | null>(null);
  const r = done ?? report;
  const ok = r.mismatches.length === 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={done ? 'Kết quả nhập dữ liệu' : 'Kiểm tra dữ liệu bản HTML'} description={path} className="w-[680px]">
        <div className="flex flex-col gap-3 text-sm">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-surface-2 p-3">
            <span>Nhân viên: <b>{r.employees}</b></span><span>Ca: <b>{r.shifts}</b></span>
            <span>Dòng số liệu: <b>{r.entries}</b></span><span>Quầy bù: <b>{r.counterEntries}</b></span>
            <span className="col-span-2">Tháng: {r.months.join(', ') || '–'}</span>
            <span className="col-span-2">Đối chiếu khớp với bản HTML: {r.verifiedMonths.length ? r.verifiedMonths.join(', ') : 'không có kết quả để đối chiếu'}</span>
          </div>
          {!ok && (
            <div className="rounded-md bg-bad-soft px-3 py-2 text-bad">
              <b>Số liệu không khớp bản HTML ({r.mismatches.length}). Không nhập.</b>
              <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5">{r.mismatches.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
          {r.warnings.length > 0 && (
            <div className="rounded-md bg-warn-soft px-3 py-2 text-warn">
              <b>Lưu ý ({r.warnings.length})</b>
              <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5">{r.warnings.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          )}
          {done?.committed && <p className="rounded-md bg-ok-soft px-3 py-2 text-ok">Đã nhập xong. Bản sao lưu trước khi nhập: {done.safetyBackup}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>{done ? 'Đóng' : 'Hủy'}</Button>
            {!done && ok && (
              <Button onClick={async () => {
                if (!(await app.requireManager())) return;
                const res = await run(() => api.importRun(path));
                if (res) { setDone(res); app.bump(); }
              }}>Nhập dữ liệu</Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
