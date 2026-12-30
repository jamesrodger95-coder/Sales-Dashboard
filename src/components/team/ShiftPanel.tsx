'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import OpenItems, { postJson } from './OpenItems';
import {
  DUE_GROUPS, DUE_GROUP_LABEL, fmtYmd,
  type DueItem, type DueList, type OpenItem,
} from '@/lib/handover-shared';
import type { MemberId } from '@/lib/team-shared';

const FIRST = 8;

/** What's waiting for this person: items handed over, then follow-ups due. */
export default function ShiftPanel({ memberId, name }: { memberId: MemberId; name: string }) {
  const [open, setOpen] = useState<OpenItem[] | null>(null);
  const [due, setDue] = useState<DueList | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [dueError, setDueError] = useState<string | null>(null);

  const get = async <T,>(url: string): Promise<T> => {
    const res = await fetch(url, { cache: 'no-store' });
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
    return j;
  };
  const loadOpen = useCallback(async () => {
    try {
      const j = await get<{ open: OpenItem[] }>('/api/handover');
      setOpen(j.open.filter(i => i.owner === memberId));
      setOpenError(null);
    } catch (err) { setOpenError(err instanceof Error ? err.message : 'Failed to load'); }
  }, [memberId]);
  const loadDue = useCallback(async () => {
    try { setDue(await get<DueList>(`/api/team/due?person=${memberId}`)); setDueError(null); }
    catch (err) { setDueError(err instanceof Error ? err.message : 'Failed to load'); }
  }, [memberId]);

  useEffect(() => {
    loadOpen(); loadDue();
    const t = setInterval(() => { loadOpen(); loadDue(); }, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [loadOpen, loadDue]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4 items-start">
      <Card title={`Handed to ${name}`} count={open?.length} action={<Link href="/team/handover" className="text-[11px] text-sky-300 hover:underline">Add a handover</Link>}>
        {openError ? <Problem text={openError} retry={loadOpen} />
          : !open ? <Quiet>Loading…</Quiet>
          : <>{!open.length && <Quiet>Nothing waiting from other shifts.</Quiet>}<OpenItems items={open} onChanged={loadOpen} /></>}
      </Card>

      <Card title="Follow-ups due" count={due?.items.length} action={<button onClick={loadDue} className="text-[11px] text-sky-300 hover:underline">Refresh</button>}>
        {due?.warnings.map(w => <p key={w} className="mb-2 text-xs text-amber-300">{w}</p>)}
        {dueError ? <Problem text={dueError} retry={loadDue} />
          : !due ? <Quiet>Checking Zoho…</Quiet>
          : !due.items.length ? <Quiet>{due.warnings.length ? 'Nothing else to show.' : 'All caught up.'}</Quiet>
          : <div className="space-y-4">{DUE_GROUPS.map(g => {
            const items = due.items.filter(i => i.group === g);
            return items.length ? <DueGroupList key={g} title={DUE_GROUP_LABEL[g]} items={items} /> : null;
          })}</div>}
      </Card>
    </div>
  );
}

function DueGroupList({ title, items }: { title: string; items: DueItem[] }) {
  const [all, setAll] = useState(false);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const tick = async (key: string, value: boolean) => {
    setDone(d => ({ ...d, [key]: value }));
    setError(null);
    try { await postJson('/api/team/due', { key, done: value }); }
    catch (err) {
      setDone(d => ({ ...d, [key]: !value }));
      setError(err instanceof Error ? err.message : 'That tick was not saved.');
    }
  };

  return (
    <section>
      <h3 className="text-xs font-semibold text-muted">{title} <span className="tabular-nums">({items.length})</span></h3>
      {error && <p role="alert" className="mt-1 text-xs text-red-400">{error}</p>}
      <ul className="mt-1 divide-y divide-[#1A1A1A]">
        {(all ? items : items.slice(0, FIRST)).map(i => (
          <li key={i.key}>
            <label className={`py-2 flex gap-3 cursor-pointer ${done[i.key] ? 'opacity-40' : ''}`}>
              <input type="checkbox" checked={!!done[i.key]} onChange={e => tick(i.key, e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-sky-400" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold text-white">{i.customer}</span>
                  {i.country && <span className="text-[11px] text-muted">{i.country}</span>}
                  {i.phone && <span className="text-[11px] text-muted tabular-nums">{i.phone}</span>}
                </span>
                <span className={`block text-sm text-gray-300 ${done[i.key] ? 'line-through' : ''}`}>{i.title}</span>
                {i.detail && <span className="block text-[11px] text-muted">{i.detail}</span>}
              </span>
              {i.group !== 'yearly' && (
                <span className={`shrink-0 text-[11px] tabular-nums ${i.daysLate > 0 ? 'text-red-400' : 'text-muted'}`} title={`Due ${fmtYmd(i.dueDate)}`}>
                  {i.daysLate > 0 ? `${i.daysLate}d late` : 'Today'}
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>
      {items.length > FIRST && (
        <button onClick={() => setAll(!all)} className="mt-1 text-[11px] text-sky-300 hover:underline">{all ? 'Show fewer' : `Show all ${items.length}`}</button>
      )}
    </section>
  );
}

export function Card({ title, count, action, children }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 className="text-sm font-semibold text-white">{title}{count ? <span className="ml-2 text-muted font-normal tabular-nums">{count}</span> : null}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export const Quiet = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-muted">{children}</p>;
export function Problem({ text, retry }: { text: string; retry: () => void }) {
  return <p role="alert" className="text-xs text-red-400">{text} <button onClick={retry} className="underline">Try again</button></p>;
}
