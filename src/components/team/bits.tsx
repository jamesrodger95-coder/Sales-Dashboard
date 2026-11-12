'use client';

// Small presentational pieces shared by the team overview and member hubs.

export function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'w-12 h-12 text-lg' : 'w-9 h-9 text-sm';
  return (
    <span className={`${cls} shrink-0 rounded-full bg-sky-400/15 border border-sky-400/30 text-sky-300 font-bold flex items-center justify-center`}>
      {name.charAt(0)}
    </span>
  );
}

export function ProgressBar({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const complete = total > 0 && done === total;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-[9px] font-semibold tracking-[0.15em] uppercase text-dim">{label}</span>
        <span className="text-xs tabular-nums text-muted">
          {total ? <><span className={complete ? 'text-emerald-400 font-semibold' : 'text-white font-semibold'}>{done}</span>/{total}</> : '—'}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[#1F1F1F] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${complete ? 'bg-emerald-400' : 'bg-sky-400'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
