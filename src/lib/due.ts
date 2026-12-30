// Gathers what the due rules need and saves ticks. SERVER-ONLY.
// Reads Zoho and the calendar; never writes to either.

import { kvCommand } from './kv-client';
import { extractLeadName, extractPhone, fetchCalendarEvents, getExternalAttendeeEmail, isSalesCall } from './google-calendar';
import { bulkGetMfg, needsStartDateRefresh, setMfgMilestone } from './ops-milestones';
import { box, james } from './sales-scope';
import { fetchAllJamesLeads, fetchDealsInScope, isZohoConfigured, loadStageHistory, stageEntryDate, type ZohoDeal } from './zoho-client';
import { DISPATCHED, REVIEW_STAGES, REVIEW_WINDOW_DAYS, dueItems, tickKeys, type Booking, type Tick } from './due-rules';
import type { DueList, PersonId } from './handover-shared';

const DAY = 86400000;
const TICKS = 'flow:ticks';
const DISPATCH_DATES = 'flow:dispatched';
const START_DATES = 'flow:started';

// Follow-ups cover more orders than the sales totals do: every measurement box
// order whoever owns it, plus James's demo and remote measurement orders. The
// sales figures elsewhere use sales-scope.ts and are not affected.
const JAMES_EVENTS = [box, 'eCommerce', 'Virtual Demo', 'Remote Measurement', 'MagniFlex Upgrade', 'Black Friday'];
export function needsFollowUp(deal: Pick<ZohoDeal, 'Owner' | 'Event'>): boolean {
  return deal.Event === box || (deal.Owner?.id === james && JAMES_EVENTS.includes(deal.Event || ''));
}

let dealCache: { data: ZohoDeal[]; expiry: number } | null = null;
let dealLoad: Promise<ZohoDeal[]> | undefined;
function followUpDeals(): Promise<ZohoDeal[]> {
  if (dealCache && Date.now() < dealCache.expiry) return Promise.resolve(dealCache.data);
  const since = Math.floor(Date.now() / 1000) - 550 * 86400;
  return dealLoad ??= Promise.all([
    fetchDealsInScope(`(Event:equals:${box})`, since),
    fetchDealsInScope(`(Owner:equals:${james})`, since),
  ]).then(groups => {
    const data = Array.from(new Map(groups.flat().filter(needsFollowUp).map(d => [d.id, d])).values());
    dealCache = { data, expiry: Date.now() + 5 * 60 * 1000 };
    return data;
  }).finally(() => { dealLoad = undefined; });
}

// Stage history costs one Zoho call per order, so look up a few at a time and
// remember the answer. The date an order entered a stage doesn't change.
const LOOKUPS_PER_LOAD = 40;
const noDate = new Map<string, number>();

/** When each order entered `stage`, from our own store first, then Zoho. */
async function stageDates(hash: string, ids: string[], stage: string, warnings: string[]): Promise<Map<string, string>> {
  const dates = await hashGet(hash, ids);
  const wanted = ids.filter(id => !dates.has(id) && (noDate.get(`${stage}:${id}`) ?? 0) < Date.now());
  const batch = wanted.slice(0, LOOKUPS_PER_LOAD);
  const found: string[] = [];
  let failed = 0;
  for (let i = 0; i < batch.length; i += 10) {
    await Promise.all(batch.slice(i, i + 10).map(async id => {
      try {
        const date = stageEntryDate(await loadStageHistory(id), stage);
        if (date) { dates.set(id, date); found.push(id, date); }
        else noDate.set(`${stage}:${id}`, Date.now() + 6 * 3600 * 1000);
      } catch { failed++; }
    }));
  }
  if (found.length) await kvCommand('HSET', hash, ...found);
  const left = wanted.length - batch.length + failed;
  if (left) warnings.push(`${left} order${left === 1 ? '' : 's'} at "${stage}" still to be read from Zoho. Refresh in a minute for the full list.`);
  return dates;
}

async function hashGet(hash: string, fields: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < fields.length; i += 500) {
    const chunk = fields.slice(i, i + 500);
    const values = await kvCommand<(string | null)[]>('HMGET', hash, ...chunk);
    values.forEach((v, n) => { if (v) out.set(chunk[n], v); });
  }
  return out;
}

/** Today's follow-ups for one person, or for the whole team. */
export async function getDueList(person?: PersonId): Promise<DueList> {
  if (!isZohoConfigured()) return { items: [], warnings: ['Zoho is not connected, so follow-ups cannot be worked out.'] };
  const now = new Date();
  const warnings: string[] = [];
  const attempt = async <T,>(load: Promise<T>, fallback: T, warning: string): Promise<T> => {
    try { return await load; } catch (err) {
      console.error('[due]', warning, err instanceof Error ? err.message : err);
      warnings.push(warning);
      return fallback;
    }
  };

  const [leads, deals, bookings] = await Promise.all([
    attempt(fetchAllJamesLeads(), [], 'Leads could not be loaded from Zoho, so lead follow-ups are missing.'),
    attempt(followUpDeals(), [], 'Orders could not be loaded from Zoho, so order follow-ups are missing.'),
    attempt(upcomingBookings(now), [], 'The calendar could not be loaded. Check for bookings before sending lead messages.'),
  ]);

  // Dispatch dates: a stage change always updates Modified_Time, so an order
  // untouched for longer than the window can't have a step due.
  const recent = deals.filter(d => REVIEW_STAGES.includes(d.Stage) && now.getTime() - Date.parse(d.Modified_Time) < REVIEW_WINDOW_DAYS * DAY);
  const dispatched = await stageDates(DISPATCH_DATES, recent.map(d => d.id), DISPATCHED, warnings);

  // Sent updates and start dates come from /ops/production. Where it only has a
  // rough start date, use Zoho's, but leave its record alone.
  const building = deals.filter(d => d.Stage === 'In Manufacturing');
  const mfg = await bulkGetMfg(building.map(d => d.id));
  const rough = building.filter(d => needsStartDateRefresh(mfg.get(d.id))).map(d => d.id);
  const started = await stageDates(START_DATES, rough, 'In Manufacturing', warnings);
  started.forEach((startDate, dealId) => mfg.set(dealId, { ...(mfg.get(dealId) ?? { dealId, entries: {} }), startDate }));

  const raw = await hashGet(TICKS, tickKeys({ leads, deals, bookings, now }));
  const ticks = new Map(Array.from(raw, ([k, v]) => [k, JSON.parse(v) as Tick]));
  const items = dueItems({ leads, deals, bookings, dispatched, mfg, ticks, now });
  return { items: person && person !== 'james' ? items.filter(i => i.owners.includes(person)) : items, warnings };
}

async function upcomingBookings(now: Date): Promise<Booking[]> {
  const events = await fetchCalendarEvents(now.toISOString(), new Date(now.getTime() + 30 * DAY).toISOString());
  return events.filter(isSalesCall).map(e => ({
    id: e.id, name: extractLeadName(e), email: getExternalAttendeeEmail(e), phone: extractPhone(e), start: e.start,
  }));
}

export function isDueKey(v: unknown): v is string {
  return typeof v === 'string' && /^(mfg:\d+\|week\d{1,2}|[\w@.-]{1,200}\|[a-z0-9-]{1,40})$/.test(v);
}

/** Tick or untick one follow-up. Production updates use the same record as /ops. */
export async function setDueDone(key: string, by: PersonId, done: boolean): Promise<void> {
  const at = new Date().toISOString();
  const mfg = key.match(/^mfg:(\d+)\|(week\d+)$/);
  if (mfg) await setMfgMilestone(mfg[1], mfg[2], done ? { sent: true, sentAt: at, sentBy: by } : { sent: false });
  else if (done) await kvCommand('HSET', TICKS, key, JSON.stringify({ at, by } satisfies Tick));
  else await kvCommand('HDEL', TICKS, key);
}
