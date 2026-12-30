'use client';

import { useState } from 'react';
import {
  CATEGORY_LABEL, PEOPLE, dayNumber, fmtYmd, personName, ukDate,
  type Category, type OpenItem, type PersonId,
} from '@/lib/handover-shared';

export const CATEGORY_STYLE: Record<Category, string> = {
  problem: 'text-red-300 bg-red-500/10 border-red-500/30',
  action: 'text-sky-300 bg-sky-400/10 border-sky-400/30',
  waiting: 'text-amber-300 bg-amber-400/10 border-amber-400/30',
  done: 'text-emerald-300 bg-emerald-400/10 border-emerald-400/30',
};

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
  return j as T;
}

export function CategoryPill({ category }: { category: Category }) {
  return <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-medium ${CATEGORY_STYLE[category]}`}>{CATEGORY_LABEL[category]}</span>;
}

/** Unfinished handover items: tick off, pass on, or move the date. */
export default function OpenItems({ items, showOwner, onChanged }: {
  items: OpenItem[]; showOwner?: boolean; onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<OpenItem | null>(null);

  const run = async (item: OpenItem, body: Record<string, unknown>) => {
    setBusy(item.id);
    setError(null);
    try {
      await postJson('/api/handover', { id: item.id, ...body });
      setUndo(body.action === 'complete' ? item : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That was not saved.');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const today = dayNumber(ukDate(Date.now()));
  return (
    <div>
      {error && <p role="alert" className="mb-2 text-xs text-red-400">{error}</p>}
      {undo && (
        <p className="mb-2 text-xs text-muted">
          Finished: {undo.customer || undo.text}. <button className="underline text-sky-300" onClick={() => run(undo, { action: 'reopen' })}>Undo</button>
        </p>
      )}
      <ul className="divide-y divide-[#1A1A1A]">
        {items.map(item => {
          const late = !!item.due && dayNumber(item.due) < today;
          return (
            <li key={item.id} className={`py-3 flex gap-3 ${busy === item.id ? 'opacity-50' : ''}`}>
              <input
                type="checkbox" checked={false} disabled={busy !== null}
                onChange={() => run(item, { action: 'complete' })}
                aria-label={`Mark as done: ${item.text}`}
                className="mt-0.5 w-4 h-4 shrink-0 accent-sky-400 cursor-pointer"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {item.customer && <span className="text-sm font-semibold text-white">{item.customer}</span>}
                  <CategoryPill category={item.category} />
                  {late && <span className="text-[11px] text-red-400">Overdue</span>}
                </div>
                <p className="mt-1 text-sm text-gray-300 break-words">{item.text}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                  <span>From {personName(item.from)}, {fmtYmd(item.shiftDate)}</span>
                  <label className="flex items-center gap-1">{showOwner ? 'Owner' : 'Pass to'}
                    <select
                      value={item.owner ?? ''} disabled={busy !== null}
                      onChange={e => run(item, { action: 'update', owner: e.target.value as PersonId })}
                      className="bg-[#0A0A0A] border border-[#2A2A2A] rounded px-1.5 py-0.5 text-gray-300"
                    >
                      {PEOPLE.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="flex items-center gap-1">Due
                    <input
                      type="date" value={item.due ?? ''} disabled={busy !== null}
                      onChange={e => run(item, { action: 'update', due: e.target.value || null })}
                      className="bg-[#0A0A0A] border border-[#2A2A2A] rounded px-1.5 py-0.5 text-gray-300 [color-scheme:dark]"
                    />
                  </label>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
