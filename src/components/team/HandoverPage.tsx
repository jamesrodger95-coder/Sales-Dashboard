'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import OpenItems, { CategoryPill, postJson } from './OpenItems';
import { Card, Problem, Quiet } from './ShiftPanel';
import {
  CATEGORIES, CATEGORY_LABEL, PEOPLE, fmtYmd, needsOwner, personName, ukDate,
  type Category, type Handover, type HandoverDraft, type HandoverItem, type OpenItem, type PersonId,
} from '@/lib/handover-shared';

interface Data { me: PersonId | null; draft: HandoverDraft | null; open: OpenItem[]; recent: Handover[] }

const field = 'bg-[#0A0A0A] border border-[#2A2A2A] rounded-lg px-2.5 py-1.5 text-sm text-white focus:border-sky-400/60 outline-none [color-scheme:dark]';
const primary = 'px-4 py-2 rounded-lg text-sm font-medium bg-sky-400 text-black hover:bg-sky-300 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
const secondary = 'px-3 py-2 rounded-lg text-sm border border-[#333] text-muted hover:text-white hover:border-[#555] transition-colors disabled:opacity-40';

export default function HandoverPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/handover', { cache: 'no-store' });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
      setData(j);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="max-w-[1000px] mx-auto px-4 sm:px-5 py-6 space-y-4">
      <div className="mb-2">
        <h1 className="text-2xl font-bold text-white tracking-tight">Handover</h1>
        <p className="text-sm text-muted mt-1">Paste your end-of-shift update, check how it was sorted, then confirm it for the next shift.</p>
      </div>
      {error && <Problem text={error} retry={load} />}
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
      {!data ? !error && <Quiet>Loading…</Quiet> : <>
        {!data.me ? <Card title="New handover"><Quiet>Choose your name in the menu at the top of the page to add a handover.</Quiet></Card>
          : data.draft
          ? <Review key={data.draft.id} draft={data.draft} warning={warning} onReload={load} onFinished={text => { setWarning(null); setNotice(text); load(); }} />
          : <Paste me={data.me} onSorted={(draft, w) => { setNotice(null); setWarning(w); setData({ ...data, draft }); }} />}
        <Card title="Still open" count={data.open.length}>
          {!data.open.length && <Quiet>Nothing open across the team.</Quiet>}
          <OpenItems items={data.open} showOwner onChanged={load} />
        </Card>
        <Card title="Recent handovers">
          {!data.recent.length ? <Quiet>Confirmed handovers will appear here.</Quiet>
            : <div className="divide-y divide-[#1A1A1A]">{data.recent.map(h => <Past key={h.id} handover={h} />)}</div>}
        </Card>
      </>}
    </div>
  );
}

function Paste({ me, onSorted }: { me: PersonId; onSorted: (d: HandoverDraft, warning: string | null) => void }) {
  const [text, setText] = useState('');
  const [author, setAuthor] = useState<PersonId>(me);
  const [shiftDate, setShiftDate] = useState(() => ukDate(Date.now()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sort = async () => {
    setBusy(true);
    setError(null);
    try {
      const j = await postJson<{ draft: HandoverDraft; warning: string | null }>('/api/handover', { action: 'sort', text, author, shiftDate });
      onSorted(j.draft, j.warning);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Your text is still here.');
      setBusy(false);
    }
  };

  return (
    <Card title="New handover">
      <div className="flex flex-wrap gap-4 mb-3 text-xs text-muted">
        <label className="flex items-center gap-2">Shift date
          <input type="date" value={shiftDate} onChange={e => setShiftDate(e.target.value)} className={field} />
        </label>
        {me === 'james' && (
          <label className="flex items-center gap-2">From
            <select value={author} onChange={e => setAuthor(e.target.value as PersonId)} className={field}>
              {PEOPLE.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <textarea
        value={text} onChange={e => setText(e.target.value)} rows={10} disabled={busy} aria-label="Your end-of-shift update"
        placeholder="Paste your WhatsApp update here" className={`${field} w-full leading-relaxed`}
      />
      {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
      <div className="mt-3 flex items-center gap-3">
        <button onClick={sort} disabled={busy || !text.trim()} className={primary}>{busy ? 'Sorting…' : 'Sort my update'}</button>
        <span className="text-xs text-muted">Nothing is shared until you confirm.</span>
      </div>
    </Card>
  );
}

function Review({ draft, warning, onReload, onFinished }: {
  draft: HandoverDraft; warning: string | null; onReload: () => void; onFinished: (notice: string) => void;
}) {
  const [items, setItems] = useState(draft.items);
  const [shiftDate, setShiftDate] = useState(draft.shiftDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep edits safe if the tab closes. Saves are queued so that an older one
  // can't land after a newer one, or after the draft has been confirmed.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    timer.current = setTimeout(() => {
      queue.current = queue.current.then(() => postJson('/api/handover', { action: 'save-draft', id: draft.id, items, shiftDate }))
        .then(() => setError(null), err => setError(`Your last edit is not saved yet: ${err instanceof Error ? err.message : 'try again'}`));
    }, 800);
    return () => clearTimeout(timer.current);
  }, [items, shiftDate, draft.id]);

  const edit = (id: string, patch: Partial<HandoverItem>) => setItems(list => list.map(i => (i.id === id ? { ...i, ...patch } : i)));
  const add = () => setItems(list => [...list, { id: crypto.randomUUID(), category: 'action', customer: '', text: '', owner: null, due: null, flag: null }]);

  const finish = async (body: Record<string, unknown>, notice: string) => {
    setBusy(true);
    setError(null);
    clearTimeout(timer.current);
    await queue.current;
    try { await postJson('/api/handover', { id: draft.id, ...body }); onFinished(notice); }
    catch (err) { setError(err instanceof Error ? err.message : 'That was not saved.'); setBusy(false); }
  };

  const filled = items.filter(i => i.text.trim());
  const missing = filled.filter(needsOwner).length;
  const flagged = filled.filter(i => i.flag).length;

  return (
    <Card title={`Check ${personName(draft.author)}'s handover`} count={filled.length} action={
      <label className="flex items-center gap-2 text-xs text-muted">Shift date
        <input type="date" value={shiftDate} onChange={e => setShiftDate(e.target.value)} className={field} />
      </label>
    }>
      {draft.source === 'claude' && <p className="mb-3 text-xs text-muted">Your Claude saved this draft. It isn&apos;t shared until you confirm it.</p>}
      {warning && <p className="mb-3 text-xs text-amber-300">{warning}</p>}
      <details className="mb-4 text-xs text-muted">
        <summary className="cursor-pointer hover:text-white">Original message</summary>
        <p className="mt-2 whitespace-pre-wrap rounded-lg bg-[#0A0A0A] border border-[#1A1A1A] p-3 text-gray-300">{draft.original}</p>
      </details>

      {CATEGORIES.map(c => {
        const list = items.filter(i => i.category === c);
        return list.length ? (
          <section key={c} className="mb-5">
            <h3 className="mb-2 text-xs font-semibold text-muted">{CATEGORY_LABEL[c]} ({list.length})</h3>
            <div className="space-y-2">{list.map(i => <EditItem key={i.id} item={i} onEdit={p => edit(i.id, p)} onRemove={() => setItems(l => l.filter(x => x.id !== i.id))} />)}</div>
          </section>
        ) : null;
      })}
      <button onClick={add} className="text-xs text-sky-300 hover:underline">Add an item</button>

      {error && <p role="alert" className="mt-3 text-xs text-red-400">{error} <button onClick={onReload} className="underline">Reload</button></p>}
      <div className="mt-5 pt-4 border-t border-[#1A1A1A] flex flex-wrap items-center gap-3">
        <button disabled={busy || !filled.length || missing > 0} className={primary}
          onClick={() => finish({ action: 'confirm', items: filled, shiftDate }, 'Handover confirmed. The next shift can see it now.')}>
          {busy ? 'Saving…' : 'Confirm handover'}
        </button>
        <button disabled={busy} className={secondary}
          onClick={() => { if (window.confirm('Discard this draft? The pasted message and your edits will be deleted.')) finish({ action: 'discard' }, 'Draft discarded.'); }}>
          Discard
        </button>
        {(missing > 0 || flagged > 0) && (
          <span className="text-xs text-amber-300">
            {[missing && `${missing} need${missing === 1 ? 's' : ''} an owner`, flagged && `${flagged} to check`].filter(Boolean).join(', ')}
          </span>
        )}
      </div>
    </Card>
  );
}

function EditItem({ item, onEdit, onRemove }: { item: HandoverItem; onEdit: (p: Partial<HandoverItem>) => void; onRemove: () => void }) {
  const open = item.category !== 'done';
  return (
    <div className={`rounded-xl border p-3 ${item.flag || needsOwner(item) ? 'border-amber-400/40' : 'border-[#1F1F1F]'}`}>
      {item.flag && (
        <p className="mb-2 text-xs text-amber-300">{item.flag} <button onClick={() => onEdit({ flag: null })} className="underline">Looks right</button></p>
      )}
      <div className="flex flex-wrap gap-2">
        <input value={item.customer} onChange={e => onEdit({ customer: e.target.value })} placeholder="Customer" aria-label="Customer" className={`${field} w-full sm:w-44`} />
        <select value={item.category} onChange={e => onEdit({ category: e.target.value as Category })} aria-label="Category" className={field}>
          {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
        {open && <>
          <select value={item.owner ?? ''} onChange={e => onEdit({ owner: (e.target.value || null) as PersonId | null })} aria-label="Next owner" className={`${field} ${item.owner ? '' : 'border-amber-400/60'}`}>
            <option value="">Who&apos;s next?</option>
            {PEOPLE.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="date" value={item.due ?? ''} onChange={e => onEdit({ due: e.target.value || null })} aria-label="Due date" className={field} />
        </>}
        <button onClick={onRemove} className="ml-auto text-xs text-muted hover:text-red-300">Remove</button>
      </div>
      <textarea value={item.text} onChange={e => onEdit({ text: e.target.value })} rows={2} placeholder="What happened, or what's needed" aria-label="Details" className={`${field} mt-2 w-full`} />
    </div>
  );
}

function Past({ handover: h }: { handover: Handover }) {
  return (
    <details className="py-3 group">
      <summary className="cursor-pointer flex flex-wrap items-baseline gap-x-3 text-sm">
        <span className="font-semibold text-white">{personName(h.author)}</span>
        <span className="text-muted">{fmtYmd(h.shiftDate)}</span>
        <span className="text-xs text-muted">{CATEGORIES.map(c => [c, h.items.filter(i => i.category === c).length] as const).filter(([, n]) => n).map(([c, n]) => `${n} ${CATEGORY_LABEL[c].toLowerCase()}`).join(', ')}</span>
      </summary>
      <ul className="mt-3 space-y-2">
        {h.items.map(i => (
          <li key={i.id} className="flex gap-2 text-sm text-gray-300">
            <CategoryPill category={i.category} />
            <span className="min-w-0 break-words">{i.customer && <strong className="text-white">{i.customer}: </strong>}{i.text}{i.owner && <span className="text-muted"> ({personName(i.owner)}{i.due ? `, ${fmtYmd(i.due)}` : ''})</span>}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 whitespace-pre-wrap rounded-lg bg-[#0A0A0A] border border-[#1A1A1A] p-3 text-xs text-muted">{h.original}</p>
    </details>
  );
}
