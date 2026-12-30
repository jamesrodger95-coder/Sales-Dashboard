// Handovers - storage. SERVER-ONLY.
//
//   handover:<id>            the confirmed handover, never edited afterwards
//   handover:index           sorted set of ids by time confirmed
//   handover:open            hash of unfinished items, one field per item
//   handover:closed          hash of finished items, with who and when
//   handover:draft:<person>  one unconfirmed draft per person
//
// Each open item is its own field, so two people ticking at once never
// overwrite each other. There's no file fallback: losing a handover quietly
// would be worse than an error.

import crypto from 'crypto';
import { kvCommand, kvDel, kvGet, kvSet, kvTransaction } from './kv-client';
import {
  CATEGORIES, isPersonId, isYmd, needsOwner, ukDate,
  type Category, type Handover, type HandoverDraft, type HandoverItem, type OpenItem, type PersonId,
} from './handover-shared';

const INDEX = 'handover:index';
const OPEN = 'handover:open';
const CLOSED = 'handover:closed';
const key = (id: string) => `handover:${id}`;
const draftKey = (p: PersonId) => `handover:draft:${p}`;

export const MAX_TEXT = 20_000;
const MAX_ITEMS = 150;

/** A problem the person can fix, safe to show as is. */
export class HandoverError extends Error {}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function sanitiseItems(raw: unknown): HandoverItem[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_ITEMS) throw new HandoverError(`That's more than ${MAX_ITEMS} items. Split it into two handovers.`);
  const seen = new Set<string>();
  return raw.flatMap(value => {
    const r = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    const text = str(r.text, 1000);
    if (!text) return [];
    let id = typeof r.id === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(r.id) ? r.id : crypto.randomUUID();
    if (seen.has(id)) id = crypto.randomUUID();
    seen.add(id);
    return [{
      id,
      category: CATEGORIES.includes(r.category as Category) ? r.category as Category : 'action',
      customer: str(r.customer, 120),
      text,
      owner: isPersonId(r.owner) ? r.owner : null,
      due: isYmd(r.due) ? r.due : null,
      flag: str(r.flag, 300) || null,
    }];
  });
}

// --- Drafts ----------------------------------------------------------------

export function getDraft(person: PersonId): Promise<HandoverDraft | null> {
  return kvGet<HandoverDraft>(draftKey(person));
}

export async function saveDraft(person: PersonId, input: {
  id?: string; author: PersonId; shiftDate: string; source: HandoverDraft['source']; original: string; items: unknown;
}): Promise<HandoverDraft> {
  if (input.original.length > MAX_TEXT) throw new HandoverError('That update is too long. Paste one shift at a time.');
  const draft: HandoverDraft = {
    id: input.id ?? crypto.randomUUID(),
    author: input.author,
    shiftDate: isYmd(input.shiftDate) ? input.shiftDate : ukDate(Date.now()),
    source: input.source,
    original: input.original,
    items: sanitiseItems(input.items),
    savedAt: new Date().toISOString(),
  };
  await kvSet(draftKey(person), draft);
  return draft;
}

export function discardDraft(person: PersonId): Promise<void> {
  return kvDel(draftKey(person));
}

// --- Confirming ------------------------------------------------------------

/** Turn the person's draft into a handover, using the items as they edited them. */
export async function confirmDraft(person: PersonId, id: string, rawItems: unknown, shiftDate: unknown): Promise<Handover> {
  const draft = await getDraft(person);
  if (!draft || draft.id !== id) {
    throw new HandoverError('This draft was already saved or replaced. Reload the page to see the latest.');
  }
  const items = sanitiseItems(rawItems);
  if (!items.length) throw new HandoverError('Add at least one item first.');
  const missing = items.filter(needsOwner).length;
  if (missing) throw new HandoverError(`${missing} item${missing === 1 ? ' needs' : 's need'} an owner before you can confirm.`);

  const handover: Handover = {
    id: draft.id,
    author: draft.author,
    submittedBy: person,
    shiftDate: isYmd(shiftDate) ? shiftDate : draft.shiftDate,
    createdAt: new Date().toISOString(),
    source: draft.source,
    original: draft.original,
    items: items.map(i => ({ ...i, flag: null })),
  };
  const open = handover.items.filter(i => i.category !== 'done').flatMap(i => {
    const item: OpenItem = { ...i, handoverId: handover.id, from: handover.author, shiftDate: handover.shiftDate };
    return [i.id, JSON.stringify(item)];
  });
  await kvTransaction([
    ['SET', key(handover.id), JSON.stringify(handover)],
    ['ZADD', INDEX, Date.parse(handover.createdAt), handover.id],
    ...(open.length ? [['HSET', OPEN, ...open]] : []),
    ['DEL', draftKey(person)],
  ]);
  return handover;
}

// --- Reading ---------------------------------------------------------------

const parse = <T>(raw: unknown): T | null => {
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
};
const present = <T>(v: T | null): v is T => v !== null;

/** Newest first. */
export async function listHandovers({ since = 0, limit = 30 } = {}): Promise<Handover[]> {
  const ids = await kvCommand<string[]>('ZRANGE', INDEX, '+inf', since, 'BYSCORE', 'REV', 'LIMIT', 0, limit);
  if (!ids?.length) return [];
  const rows = await kvCommand<unknown[]>('MGET', ...ids.map(key));
  return rows.map(r => parse<Handover>(r)).filter(present);
}

/** Problems first, then by due date. Undated items count as due now. */
export async function listOpen(owner?: PersonId): Promise<OpenItem[]> {
  const rows = await kvCommand<string[]>('HVALS', OPEN);
  return (rows || []).map(r => parse<OpenItem>(r)).filter(present)
    .filter(i => !owner || i.owner === owner)
    .sort((a, b) =>
      Number(b.category === 'problem') - Number(a.category === 'problem') ||
      (a.due ?? '').localeCompare(b.due ?? '') || a.shiftDate.localeCompare(b.shiftDate));
}

// --- Working through items ---------------------------------------------------

export async function completeItem(id: string, by: PersonId): Promise<OpenItem> {
  const item = parse<OpenItem>(await kvCommand('HGET', OPEN, id));
  if (!item) throw new HandoverError('That item is already finished.');
  await kvTransaction([
    ['HSET', CLOSED, id, JSON.stringify({ item, by, at: new Date().toISOString() })],
    ['HDEL', OPEN, id],
  ]);
  return item;
}

export async function reopenItem(id: string): Promise<OpenItem> {
  const closed = parse<{ item: OpenItem }>(await kvCommand('HGET', CLOSED, id));
  if (!closed) throw new HandoverError('That item is already open.');
  await kvTransaction([
    ['HSET', OPEN, id, JSON.stringify(closed.item)],
    ['HDEL', CLOSED, id],
  ]);
  return closed.item;
}

/** Pass an open item to someone else, or move its date. */
export async function updateItem(id: string, patch: { owner?: unknown; due?: unknown }): Promise<OpenItem> {
  const item = parse<OpenItem>(await kvCommand('HGET', OPEN, id));
  if (!item) throw new HandoverError('That item is already finished.');
  if (patch.owner !== undefined) {
    if (!isPersonId(patch.owner)) throw new HandoverError('Choose who should pick this up.');
    item.owner = patch.owner;
  }
  if (patch.due !== undefined) {
    if (patch.due !== null && !isYmd(patch.due)) throw new HandoverError('That date is not valid.');
    item.due = patch.due as string | null;
  }
  await kvCommand('HSET', OPEN, id, JSON.stringify(item));
  return item;
}
