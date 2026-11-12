'use client';

import { useMemo, useState } from 'react';
import {
  TIME_BLOCKS, TIME_BLOCK_LABEL, WEEKDAYS, WEEKDAY_LABEL,
  parsePastedList, ymd,
  type Cadence, type TeamTask, type TimeBlock, type Weekday,
} from '@/lib/team-shared';

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const CADENCE_LABEL: Record<Cadence, string> = { daily: 'Daily', weekly: 'Weekly', once: 'One-off' };
const GROUP_HINT: Record<Cadence, string> = {
  daily: 'Every working day, Monday to Friday.',
  weekly: 'Once a week, on a set day or any day that week.',
  once: 'A single job with a due date. It carries over until ticked.',
};

const input = 'bg-[#141414] border border-[#2A2A2A] rounded-lg px-2.5 py-1.5 text-sm text-white placeholder:text-dim focus:outline-none focus:border-sky-400/50';
const select = `${input} pr-7 text-xs [color-scheme:dark]`;

function blankTask(cadence: Cadence, block: TimeBlock = 'anytime', day: Weekday | null = null, dueDate?: string): TeamTask {
  return {
    id: newId(),
    title: '',
    cadence,
    day: cadence === 'weekly' ? day : null,
    dueDate: cadence === 'once' ? (dueDate || ymd(new Date())) : null,
    block,
    notes: '',
    link: '',
  };
}

export default function PlanEditor({ memberName, initialRole, initialTasks, onSave, onCancel }: {
  memberName: string;
  initialRole: string;
  initialTasks: TeamTask[];
  onSave: (role: string, tasks: TeamTask[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [role, setRole] = useState(initialRole);
  const [tasks, setTasks] = useState<TeamTask[]>(initialTasks);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Paste box
  const [paste, setPaste] = useState('');
  const [pasteCadence, setPasteCadence] = useState<Cadence>('daily');
  const [pasteBlock, setPasteBlock] = useState<TimeBlock>('anytime');
  const [pasteDay, setPasteDay] = useState<Weekday | null>(null);
  const [pasteDue, setPasteDue] = useState(ymd(new Date()));
  const pastedLines = useMemo(() => parsePastedList(paste), [paste]);

  const dirty = useMemo(
    () => role !== initialRole || JSON.stringify(tasks) !== JSON.stringify(initialTasks),
    [role, tasks, initialRole, initialTasks],
  );

  const patch = (id: string, p: Partial<TeamTask>) =>
    setTasks(ts => ts.map(t => (t.id === id ? { ...t, ...p } : t)));

  const changeCadence = (t: TeamTask, cadence: Cadence) =>
    patch(t.id, {
      cadence,
      day: cadence === 'weekly' ? t.day : null,
      dueDate: cadence === 'once' ? (t.dueDate || ymd(new Date())) : null,
    });

  const remove = (id: string) => setTasks(ts => ts.filter(t => t.id !== id));

  // Swap with the nearest task of the same cadence above/below.
  const move = (id: string, dir: -1 | 1) =>
    setTasks(ts => {
      const i = ts.findIndex(t => t.id === id);
      if (i < 0) return ts;
      let j = i + dir;
      while (j >= 0 && j < ts.length && ts[j].cadence !== ts[i].cadence) j += dir;
      if (j < 0 || j >= ts.length) return ts;
      const next = [...ts];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const addPasted = () => {
    const added = pastedLines.map(title => ({ ...blankTask(pasteCadence, pasteBlock, pasteDay, pasteDue), title }));
    setTasks(ts => [...ts, ...added]);
    setPaste('');
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(role.trim(), tasks.filter(t => t.title.trim()).map(t => ({ ...t, title: t.title.trim() })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
      setSaving(false);
    }
  };

  const cancel = () => {
    if (dirty && !window.confirm('Discard your changes to the plan?')) return;
    onCancel();
  };

  return (
    <div className="pb-24">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white tracking-tight">{memberName}&apos;s plan</h1>
        <p className="text-xs text-dim mt-1">
          The plan is the list of tasks {memberName} repeats. Ticks are kept separately, so editing the plan never loses them.
        </p>
      </div>

      {/* Role */}
      <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5 mb-4">
        <label className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-400 mb-2" htmlFor="role">
          Role
        </label>
        <input
          id="role"
          value={role}
          onChange={e => setRole(e.target.value)}
          placeholder="e.g. Customer success, Measurements, Admin"
          className={`${input} w-full sm:max-w-md`}
        />
      </section>

      {/* Paste a list */}
      <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5 mb-4">
        <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-400 mb-1">Paste a list</h2>
        <p className="text-xs text-dim mb-3">
          One task per line. Bullets and numbering are stripped. Add each batch with its settings below,
          e.g. paste the morning dailies, then the Friday weeklies. You can fine-tune each task afterwards.
        </p>
        <textarea
          value={paste}
          onChange={e => setPaste(e.target.value)}
          rows={6}
          placeholder={'Check new enquiries in Zoho\nReply to WhatsApp messages\nUpdate measurement tracker'}
          className={`${input} w-full font-mono text-[13px] leading-relaxed`}
        />
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className="text-xs text-muted">Add as</span>
          <select value={pasteCadence} onChange={e => setPasteCadence(e.target.value as Cadence)} className={select} aria-label="Cadence for pasted tasks">
            {(Object.keys(CADENCE_LABEL) as Cadence[]).map(c => <option key={c} value={c}>{CADENCE_LABEL[c]}</option>)}
          </select>
          {pasteCadence === 'weekly' && (
            <DaySelect value={pasteDay} onChange={setPasteDay} label="Day for pasted weekly tasks" />
          )}
          {pasteCadence === 'once' && (
            <input type="date" value={pasteDue} onChange={e => setPasteDue(e.target.value)} className={select} aria-label="Due date for pasted tasks" />
          )}
          <BlockSelect value={pasteBlock} onChange={setPasteBlock} label="Time of day for pasted tasks" />
          <button
            onClick={addPasted}
            disabled={pastedLines.length === 0}
            className="ml-auto px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-400 text-black hover:bg-sky-300 disabled:opacity-30 transition-colors"
          >
            Add {pastedLines.length || ''} task{pastedLines.length === 1 ? '' : 's'}
          </button>
        </div>
      </section>

      {/* Task groups */}
      {(['daily', 'weekly', 'once'] as Cadence[]).map(cadence => {
        const group = tasks.filter(t => t.cadence === cadence);
        return (
          <section key={cadence} className="rounded-2xl border border-[#1A1A1A] bg-surface p-5 mb-4">
            <div className="flex items-baseline justify-between gap-3 mb-1">
              <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-400">
                {CADENCE_LABEL[cadence]} tasks <span className="text-dim">· {group.length}</span>
              </h2>
            </div>
            <p className="text-xs text-dim mb-3">{GROUP_HINT[cadence]}</p>

            {group.length > 0 && (
              <ul className="space-y-2 mb-3">
                {group.map((t, idx) => (
                  <TaskEditorRow
                    key={t.id}
                    task={t}
                    first={idx === 0}
                    last={idx === group.length - 1}
                    onPatch={p => patch(t.id, p)}
                    onCadence={c => changeCadence(t, c)}
                    onMove={dir => move(t.id, dir)}
                    onRemove={() => remove(t.id)}
                  />
                ))}
              </ul>
            )}
            <button
              onClick={() => setTasks(ts => [...ts, blankTask(cadence)])}
              className="text-xs text-sky-300 hover:underline"
            >
              + Add {CADENCE_LABEL[cadence].toLowerCase()} task
            </button>
          </section>
        );
      })}

      {/* Sticky save bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#1F1F1F] bg-[#0A0A0A]/95 backdrop-blur">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
          <span className={`text-xs ${error ? 'text-red-400' : 'text-dim'}`}>
            {error ? `Couldn't save: ${error}` : dirty ? 'Unsaved changes' : 'No changes'}
          </span>
          <div className="flex gap-2">
            <button onClick={cancel} className="px-3 py-1.5 rounded-lg text-xs border border-[#333] text-muted hover:text-white hover:border-[#555]">
              Cancel
            </button>
            <button
              onClick={save}
              disabled={saving || !dirty}
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-sky-400 text-black hover:bg-sky-300 disabled:opacity-30 transition-colors"
            >
              {saving ? 'Saving…' : 'Save plan'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskEditorRow({ task, first, last, onPatch, onCadence, onMove, onRemove }: {
  task: TeamTask; first: boolean; last: boolean;
  onPatch: (p: Partial<TeamTask>) => void;
  onCadence: (c: Cadence) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(!task.title || !!task.notes || !!task.link);
  const iconBtn = 'w-7 h-7 rounded-md border border-[#2A2A2A] text-muted hover:text-white hover:border-[#444] disabled:opacity-20 disabled:hover:text-muted disabled:hover:border-[#2A2A2A] flex items-center justify-center text-xs';

  return (
    <li className="rounded-xl border border-[#222] bg-[#121212] p-2.5">
      <div className="flex flex-col md:flex-row md:items-center gap-2">
        <input
          value={task.title}
          onChange={e => onPatch({ title: e.target.value })}
          placeholder="Task"
          autoFocus={!task.title}
          className={`${input} flex-1 min-w-0`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={task.cadence} onChange={e => onCadence(e.target.value as Cadence)} className={select} aria-label="Cadence">
            {(Object.keys(CADENCE_LABEL) as Cadence[]).map(c => <option key={c} value={c}>{CADENCE_LABEL[c]}</option>)}
          </select>
          {task.cadence === 'weekly' && (
            <DaySelect value={task.day} onChange={day => onPatch({ day })} label="Day" />
          )}
          {task.cadence === 'once' && (
            <input
              type="date"
              value={task.dueDate || ''}
              onChange={e => onPatch({ dueDate: e.target.value || null })}
              className={select}
              aria-label="Due date"
            />
          )}
          <BlockSelect value={task.block} onChange={block => onPatch({ block })} label="Time of day" />
          <button onClick={() => setOpen(o => !o)} className={`${iconBtn} w-auto px-2 ${open ? 'text-sky-300 border-sky-400/40' : ''}`}>
            Notes
          </button>
          <button onClick={() => onMove(-1)} disabled={first} className={iconBtn} aria-label="Move up">↑</button>
          <button onClick={() => onMove(1)} disabled={last} className={iconBtn} aria-label="Move down">↓</button>
          <button onClick={onRemove} className={`${iconBtn} hover:!text-red-400 hover:!border-red-400/40`} aria-label="Delete task">✕</button>
        </div>
      </div>
      {open && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
          <textarea
            value={task.notes}
            onChange={e => onPatch({ notes: e.target.value })}
            rows={2}
            placeholder="How to do it, who to contact, what good looks like…"
            className={`${input} text-xs`}
          />
          <input
            value={task.link}
            onChange={e => onPatch({ link: e.target.value })}
            placeholder="Link (Zoho view, /ops/measurements, a doc…)"
            className={`${input} text-xs self-start`}
          />
        </div>
      )}
    </li>
  );
}

function DaySelect({ value, onChange, label }: { value: Weekday | null; onChange: (d: Weekday | null) => void; label: string }) {
  return (
    <select
      value={value ?? ''}
      onChange={e => onChange(e.target.value ? (Number(e.target.value) as Weekday) : null)}
      className={select}
      aria-label={label}
    >
      <option value="">Any day</option>
      {WEEKDAYS.map(d => <option key={d} value={d}>{WEEKDAY_LABEL[d]}</option>)}
    </select>
  );
}

function BlockSelect({ value, onChange, label }: { value: TimeBlock; onChange: (b: TimeBlock) => void; label: string }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value as TimeBlock)} className={select} aria-label={label}>
      {TIME_BLOCKS.map(b => <option key={b} value={b}>{TIME_BLOCK_LABEL[b]}</option>)}
    </select>
  );
}
