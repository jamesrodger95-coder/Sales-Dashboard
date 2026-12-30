// Handovers - shared types and helpers. No Node imports, so client components
// can use this file too. Storage lives in ./handover.ts.

import { TEAM, type MemberId } from './team-shared';

export type PersonId = MemberId | 'james';
export const PEOPLE: readonly { id: PersonId; name: string }[] = [...TEAM, { id: 'james', name: 'James' }];

/** Holds the name picked in the team menu. */
export const PERSON_COOKIE = 'dashboard-person';

export function isPersonId(v: unknown): v is PersonId {
  return typeof v === 'string' && PEOPLE.some(p => p.id === v);
}
export function personName(id: PersonId): string {
  return PEOPLE.find(p => p.id === id)?.name ?? id;
}

export type Category = 'problem' | 'action' | 'waiting' | 'done';
export const CATEGORIES: Category[] = ['problem', 'action', 'waiting', 'done'];
export const CATEGORY_LABEL: Record<Category, string> = {
  problem: 'Problems',
  action: 'Needs action',
  waiting: 'Waiting on customer',
  done: 'Done',
};

export interface HandoverItem {
  id: string;
  category: Category;
  /** Empty when the update isn't about one customer. */
  customer: string;
  text: string;
  /** Who picks it up next. Null means nobody was named. */
  owner: PersonId | null;
  /** YYYY-MM-DD */
  due: string | null;
  /** Something the author needs to check before confirming. */
  flag: string | null;
}

export interface HandoverDraft {
  id: string;
  /** Whose shift this was. */
  author: PersonId;
  shiftDate: string;
  source: 'dashboard' | 'claude';
  original: string;
  items: HandoverItem[];
  savedAt: string;
}

export interface Handover extends Omit<HandoverDraft, 'savedAt'> {
  submittedBy: PersonId;
  createdAt: string;
}

/** An unfinished item, carried until someone ticks it off. */
export interface OpenItem extends HandoverItem {
  handoverId: string;
  from: PersonId;
  shiftDate: string;
}

export interface DueItem {
  key: string;
  group: DueGroup;
  owners: PersonId[];
  customer: string;
  country: string | null;
  phone: string | null;
  title: string;
  detail: string;
  dueDate: string;
  daysLate: number;
}

export type DueGroup = 'new_leads' | 'lead_messages' | 'demos' | 'no_shows' | 'measurements' | 'production' | 'reviews' | 'yearly';
export const DUE_GROUP_LABEL: Record<DueGroup, string> = {
  new_leads: 'New leads',
  demos: 'Demos',
  no_shows: 'No-shows',
  lead_messages: 'Lead messages',
  measurements: 'Measurements',
  production: 'Production updates',
  reviews: 'After delivery',
  yearly: 'Yearly re-contact',
};
export const DUE_GROUPS = Object.keys(DUE_GROUP_LABEL) as DueGroup[];

export interface DueList {
  items: DueItem[];
  /** Anything that means the list may be incomplete. */
  warnings: string[];
}

/** Items that still need someone: everything except what's already done. */
export function needsOwner(item: HandoverItem): boolean {
  return item.category !== 'done' && !item.owner;
}

// ---------------------------------------------------------------------------
// Dates. The whole team shares one calendar day, set by the UK office, so a
// due date means the same thing to everyone wherever they are.
// ---------------------------------------------------------------------------

const london = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
});
/** YYYY-MM-DD in UK time. */
export function ukDate(d: Date | string | number): string {
  return london.format(new Date(d));
}
export function dayNumber(ymd: string): number {
  return Math.floor(Date.parse(ymd + 'T00:00:00Z') / 86400000);
}
export function addToYmd(ymd: string, days: number): string {
  return new Date((dayNumber(ymd) + days) * 86400000).toISOString().slice(0, 10);
}
export function isYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z'));
}
export function fmtYmd(ymd: string): string {
  return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}
