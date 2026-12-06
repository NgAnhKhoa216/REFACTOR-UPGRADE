import * as React from 'react';
import { cn } from '@/lib/utils';

const tones = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  none: 'bg-surface-2 text-muted',
  accent: 'bg-accent-soft text-accent',
};

export function Badge({ tone = 'none', className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof tones }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)} {...p} />;
}
