'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Avatar, ProgressBar } from './bits';
import PlanEditor, { newId } from './PlanEditor';
import ShiftPanel from './ShiftPanel';
import {
  TIME_BLOCKS, TIME_BLOCK_LABEL, WEEKDAYS, WEEKDAY_LABEL,
  addDays, dayProgress, flexibleWeeklyItems, itemsForDay, memberName, mondayOf,
  parseYmd, periodKeyFor, weekProgress, weekdayOf, ymd,
  type DayItem, type MemberDoc, type MemberId, type TeamTask,
} from '@/lib/team-shared';

const fmtDay = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export default function MemberHub({ memberId }: { memberId: MemberId }) {
  const name = memberName(memberId);
  const [doc, setDoc] = useState<MemberDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState<Date | null>(null);
  const [selected, setSelected] = useState<Date | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/team/${memberId}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
      setDoc(j.doc);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, [memberId]);

  useEffect(() => {
    const now = new Date();
    setToday(now);
    setSelected(now);
    load();
  }, [load]);

  // Roll "today" over at midnight if the tab is left open.
  useEffect(() => {
    if (!today) return;
    const t = setInterval(() => {
      const now = new Date();
      if (ymd(now) === ymd(today)) return;
      setSelected(s => (s && ymd(s) === ymd(today) ? now : s));
      setToday(now);
    }, 60 * 1000);
    return () => clearInterval(t);
  }, [today]);

  // ---- mutations ----------------------------------------------------------

  const toggle = useCallback(async (task: TeamTask, date: Date, done: boolean) => {
    if (!doc) return;
    const period = periodKeyFor(task, date);
    const prev = doc;
    // Optimistic tick
    const bucket = { ...(doc.done[period] || {}) };
    if (done) bucket[task.id] = new Date().toISOString();
    else delete bucket[task.id];
    setDoc({ ...doc, done: { ...doc.done, [period]: bucket } });
    try {
      const res = await fetch(`/api/team/${memberId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: task.id, period, done }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
      setDoc(j.doc);
      setError(null);
    } catch (err) {
      setDoc(prev);
      setError(`Couldn't save that tick: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }, [doc, memberId]);

  const savePlan = useCallback(async (role: string, tasks: TeamTask[]) => {
    const res = await fetch(`/api/team/${memberId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, tasks }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
    setDoc(j.doc);
    setError(null);
  }, [memberId]);

  const addOneOff = useCallback(async (title: string, dueDate: string) => {
    if (!doc) return;
    const task: TeamTask = {
      id: newId(), title, cadence: 'once', day: null, dueDate,
      block: 'anytime', notes: '', link: '',
    };
    try {
      await savePlan(doc.role, [...doc.tasks, task]);
    } catch (err) {
      setError(`Couldn't add that task: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }, [doc, savePlan]);

  // ---- render -------------------------------------------------------------

  if (!doc || !today || !selected) {
    return (
      <Shell>
        {error ? <ErrorBar message={error} onRetry={load} /> : <p className="text-xs text-dim">Loading {name}&apos;s hub…</p>}
      </Shell>
    );
  }

  if (editing) {
    return (
      <Shell>
        <PlanEditor
          memberName={name}
          initialRole={doc.role}
          initialTasks={doc.tasks}
          onSave={async (role, tasks) => { await savePlan(role, tasks); setEditing(false); }}
          onCancel={() => setEditing(false)}
        />
      </Shell>
    );
  }

  const hasPlan = doc.tasks.length > 0;

  return (
    <Shell>
      <Header name={name} role={doc.role} today={today} onEdit={() => setEditing(true)} hasPlan={hasPlan} />
      {error && <ErrorBar message={error} onRetry={load} />}
      <ShiftPanel memberId={memberId} name={name} />

      {!hasPlan ? (
        <EmptyPlan name={name} onStart={() => setEditing(true)} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <DayCard doc={doc} date={selected} today={today} onSelect={setSelected} onToggle={toggle} />
          </div>
          <div className="space-y-4">
            <WeekCard doc={doc} selected={selected} today={today} onSelect={setSelected} onToggle={toggle} />
            <OneOffCard doc={doc} selected={selected} today={today} onAdd={addOneOff} onToggle={toggle} />
          </div>
        </div>
      )}
    </Shell>
  );
}

// ===========================================================================

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="max-w-[1400px] mx-auto px-4 sm:px-5 py-6">{children}</div>;
}

function ErrorBar({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mb-4 px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-400 flex items-center justify-between gap-3">
      <span>{message}</span>
      <button onClick={onRetry} className="underline shrink-0">Reload</button>
    </div>
  );
}

function Header({ name, role, today, onEdit, hasPlan }: {
  name: string; role: string; today: Date; onEdit: () => void; hasPlan: boolean;
}) {
  return (
    <div className="flex items-start sm:items-center justify-between gap-3 mb-6 flex-col sm:flex-row">
      <div className="flex items-center gap-3">
        <Avatar name={name} size="lg" />
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">{name}</h1>
          <p className="text-xs text-dim mt-0.5">
            {role ? `${role} · ` : ''}{fmtDay(today)}
          </p>
        </div>
      </div>
      {hasPlan && (
        <button
          onClick={onEdit}
          className="px-3 py-1.5 rounded-lg text-xs border border-[#333] text-muted hover:text-white hover:border-[#555] transition-colors"
        >
          Edit plan
        </button>
      )}
    </div>
  );
}

function EmptyPlan({ name, onStart }: { name: string; onStart: () => void }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#2A2A2A] bg-surface px-6 py-12 text-center">
      <h2 className="text-white font-semibold mb-2">{name}&apos;s plan isn&apos;t set up yet</h2>
      <p className="text-sm text-muted max-w-md mx-auto mb-6 leading-relaxed">
        Paste in {name}&apos;s list of tasks, one per line. Then mark each one as daily, weekly
        or one-off, and say when in the day it happens.
      </p>
      <button
        onClick={onStart}
        className="px-4 py-2 rounded-lg text-sm font-medium bg-sky-400 text-black hover:bg-sky-300 transition-colors"
      >
        Set up {name}&apos;s plan
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Day view
// ---------------------------------------------------------------------------

function DayCard({ doc, date, today, onSelect, onToggle }: {
  doc: MemberDoc; date: Date; today: Date;
  onSelect: (d: Date) => void;
  onToggle: (t: TeamTask, d: Date, done: boolean) => void;
}) {
  const items = itemsForDay(doc, date, today);
  const progress = dayProgress(doc, date, today);
  const isToday = ymd(date) === ymd(today);
  const isWeekend = weekdayOf(date) === null;

  const step = (n: number) => {
    let d = addDays(date, n);
    // Skip weekends when stepping
    while (weekdayOf(d) === null) d = addDays(d, n);
    onSelect(d);
  };

  return (
    <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-400">
            {isToday ? 'Today' : ymd(date) < ymd(today) ? 'Looking back' : 'Looking ahead'}
          </h2>
          <p className="text-white font-semibold mt-0.5">{fmtDay(date)}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isToday && (
            <button onClick={() => onSelect(today)} className="px-2 py-1 text-[11px] text-sky-300 hover:underline">
              Back to today
            </button>
          )}
          <NavArrow dir="prev" label="Previous working day" onClick={() => step(-1)} />
          <NavArrow dir="next" label="Next working day" onClick={() => step(1)} />
        </div>
      </div>

      {items.length > 0 && (
        <div className="mb-5"><ProgressBar label="Done" done={progress.done} total={progress.total} /></div>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-dim py-8 text-center">
          {isWeekend ? 'Weekend: nothing scheduled.' : 'Nothing scheduled for this day.'}
        </p>
      ) : (
        <div className="space-y-5">
          {TIME_BLOCKS.map(block => {
            const inBlock = items
              .filter(i => i.task.block === block)
              .sort((a, b) => Number(b.overdue) - Number(a.overdue));
            if (!inBlock.length) return null;
            return (
              <div key={block}>
                <h3 className="text-[9px] font-semibold tracking-[0.15em] uppercase text-dim mb-2">
                  {TIME_BLOCK_LABEL[block]}
                </h3>
                <ul className="space-y-1.5">
                  {inBlock.map(item => (
                    <TaskRow key={item.task.id} item={item} onToggle={done => onToggle(item.task, date, done)} />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function TaskRow({ item, onToggle, extraBadge }: {
  item: DayItem; onToggle: (done: boolean) => void; extraBadge?: string;
}) {
  const { task, done, doneAt, overdue } = item;
  const external = /^https?:\/\//i.test(task.link);
  const badge =
    overdue && task.dueDate ? `Overdue · due ${fmtShort(parseYmd(task.dueDate))}`
    : extraBadge ? extraBadge
    : task.cadence === 'weekly' ? 'Weekly'
    : task.cadence === 'once' ? 'One-off'
    : null;

  return (
    <li
      className={`flex items-start gap-3 px-3 py-2.5 rounded-xl border transition-colors ${
        overdue ? 'border-red-400/30 bg-red-400/[0.04]'
        : done ? 'border-[#1A1A1A] bg-transparent'
        : 'border-[#222] bg-[#141414] hover:border-[#2E2E2E]'
      }`}
    >
      <input
        type="checkbox"
        checked={done}
        onChange={e => onToggle(e.target.checked)}
        className="mt-0.5 w-4 h-4 accent-sky-400 cursor-pointer shrink-0"
        aria-label={`Mark "${task.title}" as ${done ? 'not done' : 'done'}`}
      />
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className={`text-sm ${done ? 'text-dim line-through' : 'text-white'}`}>{task.title}</span>
          {badge && (
            <span className={`text-[10px] px-1.5 py-px rounded border ${
              overdue ? 'text-red-300 border-red-400/30' : 'text-muted border-[#2A2A2A]'
            }`}>{badge}</span>
          )}
        </div>
        {task.notes && !done && <p className="text-xs text-dim mt-1 whitespace-pre-line">{task.notes}</p>}
      </div>
      <div className="flex items-center gap-3 shrink-0 text-[11px]">
        {done && doneAt && <span className="text-emerald-400/80 tabular-nums">✓ {fmtTime(doneAt)}</span>}
        {task.link && (
          external
            ? <a href={task.link} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">Open ↗</a>
            : <Link href={task.link} className="text-sky-300 hover:underline">Open →</Link>
        )}
      </div>
    </li>
  );
}

function NavArrow({ dir, label, onClick }: { dir: 'prev' | 'next'; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="w-7 h-7 rounded-lg border border-[#2A2A2A] text-muted hover:text-white hover:border-[#444] flex items-center justify-center"
    >
      {dir === 'prev' ? '‹' : '›'}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Week view
// ---------------------------------------------------------------------------

function WeekCard({ doc, selected, today, onSelect, onToggle }: {
  doc: MemberDoc; selected: Date; today: Date;
  onSelect: (d: Date) => void;
  onToggle: (t: TeamTask, d: Date, done: boolean) => void;
}) {
  const mon = mondayOf(selected);
  const wk = weekProgress(doc, selected);
  const flexible = flexibleWeeklyItems(doc, selected);
  const fixed = doc.tasks
    .filter(t => t.cadence === 'weekly' && t.day !== null)
    .sort((a, b) => (a.day ?? 0) - (b.day ?? 0));
  const isThisWeek = ymd(mon) === ymd(mondayOf(today));

  return (
    <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-400">
            {isThisWeek ? 'This week' : 'Week'}
          </h2>
          <p className="text-white font-semibold mt-0.5">w/c {fmtShort(mon)}</p>
        </div>
        <div className="flex items-center gap-1">
          <NavArrow dir="prev" label="Previous week" onClick={() => onSelect(addDays(mon, -7))} />
          <NavArrow dir="next" label="Next week" onClick={() => onSelect(addDays(mon, 7))} />
        </div>
      </div>

      <div className="mb-4"><ProgressBar label="Week done" done={wk.done} total={wk.total} /></div>

      {/* Mon–Fri strip */}
      <div className="grid grid-cols-5 gap-1.5 mb-5">
        {WEEKDAYS.map(wd => {
          const day = addDays(mon, wd - 1);
          const p = dayProgress(doc, day, today);
          const isSel = ymd(day) === ymd(selected);
          const isToday = ymd(day) === ymd(today);
          const complete = p.total > 0 && p.done === p.total;
          return (
            <button
              key={wd}
              onClick={() => onSelect(day)}
              className={`rounded-lg border px-1 py-2 text-center transition-colors ${
                isSel ? 'border-sky-400/50 bg-sky-400/10' : 'border-[#222] hover:border-[#3A3A3A]'
              }`}
            >
              <span className={`block text-[10px] font-semibold uppercase tracking-wider ${isToday ? 'text-sky-300' : 'text-muted'}`}>
                {WEEKDAY_LABEL[wd].slice(0, 3)}
              </span>
              <span className="block text-[10px] text-dim">{day.getDate()}</span>
              <span className={`block mt-1 text-xs tabular-nums ${complete ? 'text-emerald-400 font-semibold' : 'text-white'}`}>
                {p.total ? `${p.done}/${p.total}` : '–'}
              </span>
            </button>
          );
        })}
      </div>

      {flexible.length > 0 && (
        <div className="mb-5">
          <h3 className="text-[9px] font-semibold tracking-[0.15em] uppercase text-dim mb-2">Any day this week</h3>
          <ul className="space-y-1.5">
            {flexible.map(item => (
              <TaskRow key={item.task.id} item={item} extraBadge="Weekly" onToggle={done => onToggle(item.task, selected, done)} />
            ))}
          </ul>
        </div>
      )}

      {fixed.length > 0 && (
        <div>
          <h3 className="text-[9px] font-semibold tracking-[0.15em] uppercase text-dim mb-2">Weekly schedule</h3>
          <ul className="space-y-1">
            {fixed.map(task => {
              const day = addDays(mon, (task.day ?? 1) - 1);
              const done = !!doc.done[periodKeyFor(task, day)]?.[task.id];
              return (
                <li key={task.id} className="flex items-center gap-2 text-xs">
                  <span className="w-8 shrink-0 text-dim">{WEEKDAY_LABEL[task.day!].slice(0, 3)}</span>
                  <span className={`flex-1 truncate ${done ? 'text-dim line-through' : 'text-white'}`}>{task.title}</span>
                  {done && <span className="text-emerald-400">✓</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {flexible.length === 0 && fixed.length === 0 && (
        <p className="text-xs text-dim">No weekly tasks in the plan.</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// One-offs: quick add + what's coming up
// ---------------------------------------------------------------------------

function OneOffCard({ doc, selected, today, onAdd, onToggle }: {
  doc: MemberDoc; selected: Date; today: Date;
  onAdd: (title: string, dueDate: string) => Promise<void>;
  onToggle: (t: TeamTask, d: Date, done: boolean) => void;
}) {
  const [title, setTitle] = useState('');
  const defaultDate = ymd(selected) < ymd(today) ? ymd(today) : ymd(selected);
  const [due, setDue] = useState(defaultDate);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setDue(defaultDate); }, [defaultDate]);

  const upcoming = useMemo(() => {
    const todayKey = ymd(today);
    return doc.tasks
      .filter(t => t.cadence === 'once' && t.dueDate && t.dueDate > todayKey && !doc.done.once?.[t.id])
      .sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1));
  }, [doc, today]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !due) return;
    setBusy(true);
    await onAdd(title.trim(), due);
    setBusy(false);
    setTitle('');
  };

  return (
    <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5">
      <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-400 mb-3">One-off tasks</h2>
      <form onSubmit={submit} className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-2 mb-4">
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Add a one-off task…"
          className="flex-1 min-w-0 bg-[#141414] border border-[#2A2A2A] rounded-lg px-3 py-2 text-sm text-white placeholder:text-dim focus:outline-none focus:border-sky-400/50"
        />
        <div className="flex gap-2">
          <input
            type="date"
            value={due}
            onChange={e => setDue(e.target.value)}
            className="bg-[#141414] border border-[#2A2A2A] rounded-lg px-2 py-2 text-xs text-white [color-scheme:dark] focus:outline-none focus:border-sky-400/50"
          />
          <button
            type="submit"
            disabled={busy || !title.trim()}
            className="px-3 py-2 rounded-lg text-xs font-medium bg-sky-400 text-black hover:bg-sky-300 disabled:opacity-40 transition-colors"
          >
            Add
          </button>
        </div>
      </form>

      {upcoming.length === 0 ? (
        <p className="text-xs text-dim">Nothing coming up. One-offs show on their due date and carry over until ticked.</p>
      ) : (
        <>
          <h3 className="text-[9px] font-semibold tracking-[0.15em] uppercase text-dim mb-2">Coming up</h3>
          <ul className="space-y-1.5">
            {upcoming.map(task => (
              <TaskRow
                key={task.id}
                item={{ task, done: false, doneAt: null, overdue: false }}
                extraBadge={fmtShort(parseYmd(task.dueDate!))}
                onToggle={done => onToggle(task, today, done)}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
