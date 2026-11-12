// Team hubs — storage. One KV key per team member holding their plan (tasks)
// and their tick history. Same pattern as board.ts: KV REST first when
// configured, falling back to /tmp on Vercel and ./data locally.

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { hasKV, kvGet, kvSet } from './kv-client';
import {
  CADENCES, TIME_BLOCKS, WEEKDAYS, TEAM, emptyDoc,
  type Cadence, type MemberDoc, type MemberId, type TeamTask, type TimeBlock, type Weekday,
} from './team-shared';

const isVercel = () => !!process.env.VERCEL;
const kvKey = (m: MemberId) => `team:${m}`;

function filePath(m: MemberId): string {
  return isVercel()
    ? `/tmp/team-${m}.json`
    : path.join(process.cwd(), 'data', `team-${m}.json`);
}

export async function readDoc(member: MemberId): Promise<MemberDoc> {
  if (hasKV()) {
    try {
      const doc = await kvGet<MemberDoc>(kvKey(member));
      return normalise(member, doc);
    } catch (err) {
      console.error(`[team] KV read failed for ${member}, falling back to file:`, err);
    }
  }
  try {
    const raw = await fs.readFile(filePath(member), 'utf-8');
    return normalise(member, JSON.parse(raw));
  } catch {
    return emptyDoc(member);
  }
}

async function writeDoc(doc: MemberDoc): Promise<void> {
  doc.updatedAt = new Date().toISOString();
  if (hasKV()) { await kvSet(kvKey(doc.member), doc); return; }
  const file = filePath(doc.member);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(doc, null, 2), 'utf-8');
}

export async function readAllDocs(): Promise<MemberDoc[]> {
  return Promise.all(TEAM.map(m => readDoc(m.id)));
}

function normalise(member: MemberId, doc: MemberDoc | null): MemberDoc {
  if (!doc || typeof doc !== 'object') return emptyDoc(member);
  return {
    member,
    role: typeof doc.role === 'string' ? doc.role : '',
    tasks: Array.isArray(doc.tasks) ? doc.tasks : [],
    done: doc.done && typeof doc.done === 'object' ? doc.done : {},
    updatedAt: doc.updatedAt ?? null,
  };
}

// ---------------------------------------------------------------------------
// Validation — anything coming from the browser goes through here.
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function sanitiseTask(raw: unknown): TeamTask | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title, 300);
  if (!title) return null;
  const cadence: Cadence = CADENCES.includes(r.cadence as Cadence) ? (r.cadence as Cadence) : 'daily';
  const block: TimeBlock = TIME_BLOCKS.includes(r.block as TimeBlock) ? (r.block as TimeBlock) : 'anytime';
  const day = cadence === 'weekly' && WEEKDAYS.includes(r.day as Weekday) ? (r.day as Weekday) : null;
  const dueDate = cadence === 'once' && typeof r.dueDate === 'string' && DATE_RE.test(r.dueDate) ? r.dueDate : null;
  if (cadence === 'once' && !dueDate) return null;
  const link = str(r.link, 1000);
  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 64) : crypto.randomUUID(),
    title,
    cadence,
    day,
    dueDate,
    block,
    notes: str(r.notes, 2000),
    // Only keep http(s) links or in-app paths — never javascript: etc.
    link: /^(https?:\/\/|\/)/i.test(link) ? link : '',
  };
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/** Replace the plan (role + tasks). Tick history is kept. */
export async function savePlan(member: MemberId, role: unknown, rawTasks: unknown): Promise<MemberDoc> {
  const doc = await readDoc(member);
  const tasks = (Array.isArray(rawTasks) ? rawTasks : [])
    .slice(0, 300)
    .map(sanitiseTask)
    .filter((t): t is TeamTask => t !== null);
  doc.role = str(role, 120);
  doc.tasks = tasks;
  prune(doc);
  await writeDoc(doc);
  return doc;
}

/** Tick or untick one task for one period. */
export async function setDone(member: MemberId, taskId: string, period: string, done: boolean): Promise<MemberDoc> {
  if (!/^(d:\d{4}-\d{2}-\d{2}|w:\d{4}-\d{2}-\d{2}|once)$/.test(period)) {
    throw new Error(`Invalid period: ${period}`);
  }
  const doc = await readDoc(member);
  if (!doc.tasks.some(t => t.id === taskId)) throw new Error('Task not found');
  const bucket = { ...(doc.done[period] || {}) };
  if (done) bucket[taskId] = new Date().toISOString();
  else delete bucket[taskId];
  doc.done = { ...doc.done, [period]: bucket };
  prune(doc);
  await writeDoc(doc);
  return doc;
}

const KEEP_DAYS = 120;
const KEEP_DONE_ONE_OFFS_DAYS = 30;

// Keep the key small: drop tick history older than ~4 months, ticks for
// deleted tasks, and one-offs that were finished over a month ago.
function prune(doc: MemberDoc): void {
  const now = Date.now();
  const cutoff = now - KEEP_DAYS * 86400000;
  const oneOffCutoff = now - KEEP_DONE_ONE_OFFS_DAYS * 86400000;

  const once = doc.done.once || {};
  doc.tasks = doc.tasks.filter(t =>
    t.cadence !== 'once' || !once[t.id] || new Date(once[t.id]).getTime() > oneOffCutoff,
  );

  const ids = new Set(doc.tasks.map(t => t.id));
  const next: MemberDoc['done'] = {};
  for (const [period, bucket] of Object.entries(doc.done)) {
    if (period !== 'once') {
      const date = new Date(period.slice(2));
      if (isNaN(date.getTime()) || date.getTime() < cutoff) continue;
    }
    const kept = Object.fromEntries(Object.entries(bucket).filter(([id]) => ids.has(id)));
    if (Object.keys(kept).length) next[period] = kept;
  }
  doc.done = next;
}
