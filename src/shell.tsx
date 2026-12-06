import * as React from 'react';
import {
  LayoutDashboard, PencilLine, Table2, CalendarClock, Users, FileBarChart, DatabaseBackup, Settings, Lock, Unlock, Moon, Sun,
} from 'lucide-react';
import { useApp, type Page } from '@/app';
import { cn } from '@/lib/utils';
import { Dashboard } from '@/pages/dashboard';
import { EntryPage } from '@/pages/entry';
import { RateTable } from '@/pages/rate-table';
import { ShiftsPage } from '@/pages/shifts';
import { EmployeesPage } from '@/pages/employees';
import { ReportsPage } from '@/pages/reports';
import { BackupPage } from '@/pages/backup';
import { SettingsPage } from '@/pages/settings';

const NAV: { id: Page; label: string; icon: React.ElementType }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'entry', label: 'Nhập số liệu', icon: PencilLine },
  { id: 'table', label: 'Bảng tỷ lệ', icon: Table2 },
  { id: 'shifts', label: 'Quản lý ca', icon: CalendarClock },
  { id: 'employees', label: 'Quản lý nhân viên', icon: Users },
  { id: 'reports', label: 'Báo cáo & Thống kê', icon: FileBarChart },
  { id: 'backup', label: 'Sao lưu & Phục hồi', icon: DatabaseBackup },
  { id: 'settings', label: 'Cài đặt', icon: Settings },
];

export function Shell() {
  const app = useApp();
  React.useEffect(() => {
    app.info.startupWarnings.forEach((w) => app.toast(w, 'bad'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex h-full">
      <aside className="no-print flex w-60 shrink-0 flex-col border-r bg-surface">
        <div className="px-4 pt-5 pb-4">
          <div className="text-[11px] font-medium tracking-wide text-muted uppercase">{app.info.branchName}</div>
          <div className="text-base font-semibold">Theo dõi TT/Bill</div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-2" aria-label="Màn hình">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => app.go(n.id)}
              aria-current={app.page === n.id ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors',
                app.page === n.id ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-surface-2 hover:text-foreground',
              )}
            >
              <n.icon className="size-4" />
              {n.label}
            </button>
          ))}
        </nav>
        <div className="flex flex-col gap-1 border-t p-2 text-sm">
          <button
            className="flex items-center gap-3 rounded-md px-3 py-2 text-muted hover:bg-surface-2"
            onClick={() => (app.manager ? app.lockManager() : app.requireManager())}
            title={app.manager ? 'Khóa quyền quản lý' : 'Mở khóa quyền quản lý'}
          >
            {app.manager ? <Unlock className="size-4 text-ok" /> : <Lock className="size-4" />}
            {app.manager ? `Quản lý: ${app.manager.name}` : 'Chế độ nhân viên'}
          </button>
          <button
            className="flex items-center gap-3 rounded-md px-3 py-2 text-muted hover:bg-surface-2"
            onClick={() => app.setTheme(app.theme === 'dark' ? 'light' : 'dark')}
          >
            {app.theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {app.theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
          </button>
          <div className="px-3 pt-1 text-[11px] text-muted">Phiên bản {app.info.version}</div>
        </div>
      </aside>
      <main className="print-area min-w-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-[1500px] p-6">
          {app.page === 'dashboard' && <Dashboard />}
          {app.page === 'entry' && <EntryPage />}
          {app.page === 'table' && <RateTable />}
          {app.page === 'shifts' && <ShiftsPage />}
          {app.page === 'employees' && <EmployeesPage />}
          {app.page === 'reports' && <ReportsPage />}
          {app.page === 'backup' && <BackupPage />}
          {app.page === 'settings' && <SettingsPage />}
        </div>
      </main>
    </div>
  );
}

export function PageHeader({ title, desc, children }: { title: string; desc?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {desc && <p className="mt-0.5 text-sm text-muted">{desc}</p>}
      </div>
      <div className="no-print flex flex-wrap items-end gap-2">{children}</div>
    </div>
  );
}
