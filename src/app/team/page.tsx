'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Avatar, ProgressBar } from '@/components/team/bits';
import {
  TEAM, dayProgress, weekProgress, overdueCount, weekdayOf,
  type MemberDoc,
} from '@/lib/team-shared';

export default function TeamOverview() {
  const [docs, setDocs] = useState<MemberDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/team', { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
      setDocs(j.members);
      setToday(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(load, 2 * 60 * 1000);
    return () => clearInterval(t);
  }, [load]);

  const dateLabel = today?.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const isWeekend = today ? weekdayOf(today) === null : false;

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-5 py-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white tracking-tight">Team</h1>
        <p className="text-xs text-dim mt-1">
          {dateLabel ? `${dateLabel}${isWeekend ? ' · weekend' : ''}` : 'Loading…'}
        </p>
      </div>

      {error && (
        <div className="mb-4 px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-400 flex items-center justify-between">
          <span>Couldn&apos;t load the team: {error}</span>
          <button onClick={load} className="underline">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {TEAM.map(m => {
          const doc = docs?.find(d => d.member === m.id);
          const hasPlan = !!doc && doc.tasks.length > 0;
          const td = doc && today ? dayProgress(doc, today, today) : null;
          const wk = doc && today ? weekProgress(doc, today) : null;
          const overdue = doc && today ? overdueCount(doc, today) : 0;
          return (
            <Link
              key={m.id}
              href={`/team/${m.id}`}
              className="group rounded-2xl border border-[#1A1A1A] bg-surface p-5 hover:border-sky-400/30 transition-colors flex flex-col"
            >
              <div className="flex items-center gap-3 mb-5">
                <Avatar name={m.name} />
                <div className="min-w-0">
                  <h2 className="text-white font-semibold leading-tight">{m.name}</h2>
                  <p className="text-[11px] text-dim truncate">{doc?.role || 'Role not set yet'}</p>
                </div>
              </div>

              {!docs ? (
                <p className="text-xs text-dim">Loading…</p>
              ) : !hasPlan ? (
                <p className="text-xs text-dim leading-relaxed">
                  No tasks yet. Open the hub and paste in {m.name}&apos;s list to set up their plan.
                </p>
              ) : (
                <div className="space-y-3">
                  <ProgressBar label={isWeekend ? 'Today · weekend' : 'Today'} done={td?.done ?? 0} total={td?.total ?? 0} />
                  <ProgressBar label="This week" done={wk?.done ?? 0} total={wk?.total ?? 0} />
                  {overdue > 0 && (
                    <p className="text-[11px] text-red-400">{overdue} overdue one-off{overdue === 1 ? '' : 's'}</p>
                  )}
                </div>
              )}

              <span className="mt-auto pt-5 text-[11px] text-dim group-hover:text-sky-300 transition-colors">
                Open {m.name}&apos;s hub →
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
