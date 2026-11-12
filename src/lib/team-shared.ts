// Team hubs — shared types, roster and date helpers. No Node imports so the
// client components can use this file too. Storage lives in ./team.ts.

export const TEAM = [
  { id: 'claire', name: 'Claire' },
  { id: 'althea', name: 'Althea' },
  { id: 'karen',  name: 'Karen' },
  { id: 'paul',   name: 'Paul' },
] as const;

export type MemberId = typeof TEAM[number]['id'];

export function isMemberId(v: unknown): v is MemberId {
  return typeof v === 'string' && TEAM.some(m => m.id === v);
}

export function memberName(id: MemberId): string {
  return TEAM.find(m => m.id === id)?.name ?? id;
}

// daily  → every working day (Mon–Fri)
// weekly → once a week, either on a set day or any day that week
// once   → a one-off with a due date; carries over until ticked
export type Cadence = 'daily' | 'weekly' | 'once';
export const CADENCES: Cadence[] = ['daily', 'weekly', 'once'];

export type TimeBlock = 'morning' | 'midday' | 'afternoon' | 'anytime';
export const TIME_BLOCKS: TimeBlock[] = ['morning', 'midday', 'afternoon', 'anytime'];
export const TIME_BLOCK_LABEL: Record<TimeBlock, string> = {
  morning: 'Morning',
  midday: 'Midday',
  afternoon: 'Afternoon',
  anytime: 'Anytime',
};

/** 1 = Monday … 5 = Friday */
export type Weekday = 1 | 2 | 3 | 4 | 5;
export const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5];
export const WEEKDAY_LABEL: Record<Weekday, string> = {
  1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday',
};

export interface TeamTask {
  id: string;
  title: string;
  cadence: Cadence;
  /** Weekly tasks only — null means "any day this week". */
  day: Weekday | null;
  /** One-off tasks only — YYYY-MM-DD. */
  dueDate: string | null;
  block: TimeBlock;
  notes: string;
  /** Optional link — a CRM record, an /ops page, a doc. */
  link: string;
}

export interface MemberDoc {
  member: MemberId;
  role: string;
  tasks: TeamTask[];
  /**
   * Completions keyed by period, then task id → ISO timestamp it was ticked.
   *   d:YYYY-MM-DD → daily tasks for that day
   *   w:YYYY-MM-DD → weekly tasks for the week starting that Monday
   *   once         → one-off tasks
   */
  done: Record<string, Record<string, string>>;
  updatedAt: string | null;
}

export function emptyDoc(member: MemberId): MemberDoc {
  return { member, role: '', tasks: [], done: {}, updatedAt: null };
}

// ---------------------------------------------------------------------------
// Dates — all in the viewer's local time, as YYYY-MM-DD strings.
// ---------------------------------------------------------------------------

export function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYmd(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/** Monday of the week containing d. */
export function mondayOf(d: Date): Date {
  const dow = d.getDay(); // 0 = Sun
  return addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), dow === 0 ? -6 : 1 - dow);
}

/** 1–5 for Mon–Fri, null at the weekend. */
export function weekdayOf(d: Date): Weekday | null {
  const dow = d.getDay();
  return dow >= 1 && dow <= 5 ? (dow as Weekday) : null;
}

export function periodKeyFor(task: TeamTask, date: Date): string {
  if (task.cadence === 'daily') return `d:${ymd(date)}`;
  if (task.cadence === 'weekly') return `w:${ymd(mondayOf(date))}`;
  return 'once';
}

export function isDone(doc: MemberDoc, task: TeamTask, date: Date): boolean {
  return !!doc.done[periodKeyFor(task, date)]?.[task.id];
}

export function doneAt(doc: MemberDoc, task: TeamTask, date: Date): string | null {
  return doc.done[periodKeyFor(task, date)]?.[task.id] ?? null;
}

// ---------------------------------------------------------------------------
// What shows on a given day
// ---------------------------------------------------------------------------

export interface DayItem {
  task: TeamTask;
  done: boolean;
  doneAt: string | null;
  /** One-off whose due date has passed and still isn't ticked. */
  overdue: boolean;
}

/**
 * Everything on the list for `date`: daily tasks (weekdays only), weekly tasks
 * pinned to that weekday, and one-offs due that day. When `date` is `today`,
 * unticked one-offs from earlier days carry over as overdue. Pass `today` as
 * null to count each one-off only on its due date (used for week totals).
 */
export function itemsForDay(doc: MemberDoc, date: Date, today: Date | null): DayItem[] {
  const wd = weekdayOf(date);
  const key = ymd(date);
  const todayKey = today ? ymd(today) : null;
  const items: DayItem[] = [];
  for (const task of doc.tasks) {
    const at = doneAt(doc, task, date);
    if (task.cadence === 'daily' && wd) {
      items.push({ task, done: !!at, doneAt: at, overdue: false });
    } else if (task.cadence === 'weekly' && wd && task.day === wd) {
      items.push({ task, done: !!at, doneAt: at, overdue: false });
    } else if (task.cadence === 'once' && task.dueDate) {
      const doneDay = at ? ymd(new Date(at)) : null;
      if (task.dueDate === key) {
        items.push({ task, done: !!at, doneAt: at, overdue: false });
      } else if (key === todayKey && task.dueDate < key && (!at || doneDay === key)) {
        // Carried over: still open, or finished today after being late.
        items.push({ task, done: !!at, doneAt: at, overdue: !at });
      }
    }
  }
  return items;
}

/** Weekly tasks with no fixed day — "any time this week". */
export function flexibleWeeklyItems(doc: MemberDoc, date: Date): DayItem[] {
  return doc.tasks
    .filter(t => t.cadence === 'weekly' && t.day === null)
    .map(task => {
      const at = doneAt(doc, task, date);
      return { task, done: !!at, doneAt: at, overdue: false };
    });
}

export interface Progress { done: number; total: number }

export function dayProgress(doc: MemberDoc, date: Date, today: Date | null): Progress {
  const items = itemsForDay(doc, date, today);
  return { done: items.filter(i => i.done).length, total: items.length };
}

/** All daily + weekly + one-off work for the Mon–Fri week containing `date`. */
export function weekProgress(doc: MemberDoc, date: Date): Progress {
  const mon = mondayOf(date);
  let done = 0;
  let total = 0;
  for (const wd of WEEKDAYS) {
    // No carry-overs: each one-off counts once, on its due date.
    for (const item of itemsForDay(doc, addDays(mon, wd - 1), null)) {
      total++;
      if (item.done) done++;
    }
  }
  for (const item of flexibleWeeklyItems(doc, date)) {
    total++;
    if (item.done) done++;
  }
  return { done, total };
}

export function overdueCount(doc: MemberDoc, today: Date): number {
  const key = ymd(today);
  return doc.tasks.filter(t =>
    t.cadence === 'once' && t.dueDate && t.dueDate < key && !doc.done.once?.[t.id],
  ).length;
}

// ---------------------------------------------------------------------------
// Turning a pasted list into tasks
// ---------------------------------------------------------------------------

/** One task per line; strips bullets ("- ", "• ", "* ") and numbering ("1.", "2)"). */
export function parsePastedList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•–]|\d+[.)]|\[\s?[xX]?\s?\])\s*/, '').trim())
    .filter(Boolean);
}
