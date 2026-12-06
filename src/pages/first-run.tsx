import * as React from 'react';
import { api, errText } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';

/** Lần đầu mở app: tạo tài khoản quản lý (tên + PIN). */
export function FirstRun({ onDone }: { onDone: () => void }) {
  const [name, setName] = React.useState('');
  const [pin, setPin] = React.useState('');
  const [pin2, setPin2] = React.useState('');
  const [error, setError] = React.useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin !== pin2) return setError('Hai lần nhập PIN không khớp.');
    try {
      await api.managerSetupFirst(name, pin);
      onDone();
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <div className="flex h-full items-center justify-center p-6">
      <Card className="w-[440px] p-6">
        <h1 className="text-lg font-semibold">Chào mừng đến Theo dõi TT/Bill</h1>
        <p className="mt-1 mb-5 text-sm text-muted">
          Tạo tài khoản quản lý đầu tiên. Mã PIN dùng để mở lại ca, sửa cài đặt, giao Target và phục hồi dữ liệu.
        </p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Tên quản lý">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Mã PIN (4–12 chữ số)">
            <Input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
          </Field>
          <Field label="Nhập lại mã PIN">
            <Input type="password" inputMode="numeric" value={pin2} onChange={(e) => setPin2(e.target.value)} />
          </Field>
          {error && <p className="text-sm text-bad">{error}</p>}
          <Button type="submit" disabled={!name.trim() || !pin}>
            Tạo và bắt đầu
          </Button>
        </form>
      </Card>
    </div>
  );
}
