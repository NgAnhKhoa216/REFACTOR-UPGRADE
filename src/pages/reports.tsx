import * as React from 'react';
import { FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { save } from '@tauri-apps/plugin-dialog';
import { api, type Employee, type RangeSummary, type ReportKind } from '@/lib/api';
import { useApp, useRun } from '@/app';
import { PageHeader } from '@/shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FilterBar, Ranking, useRangeFilter } from '@/pages/dashboard';
import { P, fmtDate, monthOf } from '@/lib/format';

const KINDS: [ReportKind, string][] = [
  ['daily', 'Tổng hợp theo ngày (toàn chi nhánh)'],
  ['employees', 'Kết quả từng nhân viên'],
  ['reviews', 'Đánh giá theo nguồn'],
  ['detail', 'Chi tiết số liệu nhập'],
];

export function ReportsPage() {
  const app = useApp();
  const run = useRun();
  const f = useRangeFilter();
  const [kinds, setKinds] = React.useState<ReportKind[]>(['daily', 'employees', 'reviews']);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [data, setData] = React.useState<RangeSummary | null>(null);
  React.useEffect(() => {
    api.employees(monthOf(f.hi)).then(setEmployees);
    api.rangeSummary(f.lo, f.hi).then(setData, () => setData(null));
  }, [f.lo, f.hi, app.dataVersion]);

  const exportFile = async (ext: 'xlsx' | 'csv') => {
    const list = ext === 'csv' ? kinds.slice(0, 1) : kinds;
    if (ext === 'csv' && kinds.length > 1) app.toast('CSV chỉ chứa một loại báo cáo: xuất loại đầu tiên đã chọn.', 'warn');
    const path = await save({ defaultPath: `bao-cao-tt-bill_${f.lo}_${f.hi}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return;
    await run(() => api.exportReport(list, f.lo, f.hi, f.employeeId, path), `Đã xuất ${path}`);
  };

  const rows = data?.emps.filter((e) => f.employeeId == null || e.id === f.employeeId) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Báo cáo & Thống kê" desc="Số liệu và công thức lấy trực tiếp từ database, giống màn hình Dashboard.">
        <FilterBar f={f} employees={employees} />
      </PageHeader>
      <Card className="no-print">
        <CardHeader><CardTitle>Xuất báo cáo</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-4">
            {KINDS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={kinds.includes(k)} onChange={(e) => setKinds((ks) => (e.target.checked ? [...ks, k] : ks.filter((x) => x !== k)))} />{l}
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={!kinds.length} onClick={() => exportFile('xlsx')}><FileSpreadsheet />Excel</Button>
            <Button variant="outline" disabled={!kinds.length} onClick={() => exportFile('csv')}><FileText />CSV</Button>
            <Button variant="outline" onClick={() => window.print()} title="Chọn máy in “Microsoft Print to PDF” để lưu PDF"><Printer />In / PDF</Button>
          </div>
        </CardContent>
      </Card>

      {data && (
        <div className="flex flex-col gap-4">
          <h2 className="hidden text-lg font-semibold print:block">{app.info.branchName} · Báo cáo TT/Bill {fmtDate(f.lo)} – {fmtDate(f.hi)}</h2>
          <Card>
            <CardHeader><CardTitle>Tổng hợp toàn chi nhánh</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm md:grid-cols-4">
              <span>Tổng bill: <b className="num">{data.totBill}</b></span>
              <span>Tổng TT: <b className="num">{data.totTt}</b> (quầy bù {data.qb})</span>
              <span>Tỷ lệ TT: <b className="num">{P(data.totPct)}</b> / Target {data.branchTarget}%</span>
              <span>Bill BH không TT: <b className="num">{data.totNb}</b></span>
              <span>ĐG App CRM: <b className="num">{data.reviews.crm}</b> ({P(data.sourcePct.crm)})</span>
              <span>ĐG Zalo: <b className="num">{data.reviews.zalo}</b> ({P(data.sourcePct.zalo)})</span>
              <span>ĐG QR: <b className="num">{data.reviews.qr}</b> ({P(data.sourcePct.qr)})</span>
              <span>Tổng ĐG: <b className="num">{data.totReview}</b> ({P(data.reviewPct)}){data.reviews.legacy > 0 && `, gồm ${data.reviews.legacy} chưa phân loại`}</span>
            </CardContent>
          </Card>
          <Ranking rows={rows} />
          <Card>
            <CardHeader><CardTitle>Theo ngày</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto px-0 pb-0">
              <table className="w-full text-sm">
                <thead><tr className="border-y bg-surface-2 text-right text-xs text-muted">
                  <th className="px-4 py-2 text-left font-medium">Ngày</th><th className="font-medium">Bill</th><th className="font-medium">BH không TT</th><th className="font-medium">TT NV</th><th className="font-medium">Quầy bù</th>
                  <th className="font-medium">Tổng TT</th><th className="font-medium">Tỷ lệ</th><th className="font-medium">CRM</th><th className="font-medium">Zalo</th><th className="font-medium">QR</th><th className="px-4 font-medium">Tỷ lệ ĐG</th>
                </tr></thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.date} className="num border-b border-border-soft text-right">
                      <td className="px-4 py-1.5 text-left">{fmtDate(d.date)}</td><td>{d.totBill}</td><td>{d.totNb}</td><td>{d.empTt}</td><td>{d.qb}</td><td>{d.totTt}</td>
                      <td>{P(d.totPct)}</td><td>{d.reviews.crm}</td><td>{d.reviews.zalo}</td><td>{d.reviews.qr}</td><td className="px-4">{P(d.reviewPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
