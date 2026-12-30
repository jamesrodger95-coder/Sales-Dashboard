// Zoho CRM API client — verified field names and stages
import { category, james, priyam, box } from './sales-scope';

let cachedToken: string | null = null;
let tokenExpiry = 0;
let tokenPromise: Promise<string> | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;
  if (tokenPromise) return tokenPromise;

  tokenPromise = (async () => {
    const authDomain = process.env.ZOHO_AUTH_DOMAIN || 'https://accounts.zoho.com';
    console.log('[Zoho] Refreshing access token...');
    const res = await fetch(`${authDomain}/oauth/v2/token`, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: process.env.ZOHO_CLIENT_ID || '',
        client_secret: process.env.ZOHO_CLIENT_SECRET || '',
        refresh_token: process.env.ZOHO_REFRESH_TOKEN || '',
      }),
    });
    const data = await res.json();
    if (data.error) throw new Error(`Zoho auth: ${data.error}`);
    cachedToken = data.access_token;
    tokenExpiry = Date.now() + 50 * 60 * 1000;
    console.log('[Zoho] Got token');
    return data.access_token;
  })();

  try { return await tokenPromise; }
  finally { tokenPromise = null; }
}

async function readJsonSafely(res: Response): Promise<Record<string, unknown>> {
  // Zoho Search returns 204 (no body) when nothing matches. Avoid the noisy
  // "Unexpected end of JSON input" from calling .json() on an empty response.
  if (res.status === 204) return {};
  if (!res.ok) throw new Error(`Zoho request failed (HTTP ${res.status})`);
  const text = await res.text();
  const result = JSON.parse(text);
  if (result.status === 'error') throw new Error('Zoho returned an API error');
  return result;
}

async function zohoFetch(path: string): Promise<Record<string, unknown>> {
  const apiDomain = process.env.ZOHO_API_DOMAIN || 'https://www.zohoapis.com';
  const token = await getAccessToken();
  const res = await fetch(`${apiDomain}${path}`, {
    cache: 'no-store',
    headers: { 'Authorization': `Zoho-oauthtoken ${token}` },
  });
  if (res.status === 401) {
    cachedToken = null; tokenExpiry = 0;
    const newToken = await getAccessToken();
    const retry = await fetch(`${apiDomain}${path}`, {
      cache: 'no-store', headers: { 'Authorization': `Zoho-oauthtoken ${newToken}` },
    });
    return readJsonSafely(retry);
  }
  return readJsonSafely(res);
}

async function zohoPost(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const apiDomain = process.env.ZOHO_API_DOMAIN || 'https://www.zohoapis.com';
  const token = await getAccessToken();
  const doFetch = (tk: string) => fetch(`${apiDomain}${path}`, {
    method: 'POST', cache: 'no-store',
    headers: { 'Authorization': `Zoho-oauthtoken ${tk}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let res = await doFetch(token);
  if (res.status === 401) {
    cachedToken = null; tokenExpiry = 0;
    res = await doFetch(await getAccessToken());
  }
  return res.json() as Promise<Record<string, unknown>>;
}

// --- Types (verified field names) ---

export interface ZohoLead {
  id: string;
  Full_Name: string;
  Email: string | null;
  Mobile: string | null;
  Phone: string | null;
  Status: string | null;        // "Status" field, NOT "Lead_Status"
  Lead_Source: string | null;   // Marketing source: Website, Google Ads, etc.
  Country: string | null;
  City: string | null;
  Created_Time: string;
  Modified_Time: string;
  Owner: { name: string; id: string; email: string };
}

export interface ZohoDeal {
  id: string;
  Event?: string | null;
  Deal_Name: string;
  Stage: string;
  Email: string | null;
  Phone: string | null;
  Country: string | null;
  Total_Order_Value: number | string | null;
  Contact_Name: { name: string; id: string } | null;
  Pipeline: string | null;
  Refractive_Magnification: string | null;
  Lighting_Selection: string | null;
  Loupes_Type: string | null;
  Payment_Authorisation_Date: string | null;
  Delivery_Window: string | null;
  Created_Time: string;
  Modified_Time: string;
  Owner: { name: string; id: string; email: string };
}

// --- Stage definitions (from actual Zoho data) ---

import {
  LEAD_PRE_PURCHASE, LEAD_DEMO_DONE, LEAD_PURCHASED, LEAD_NO_SHOW, LEAD_GONE_COLD, LEAD_LOST,
  DEAL_AWAITING, DEAL_IN_PROGRESS, DEAL_READY, DEAL_SHIPPED, DEAL_POST_DELIVERY, DEAL_PROBLEM,
} from './crm-stages';
export * from './crm-stages';

export type LeadCategory = 'pre_purchase' | 'demo_done' | 'purchased' | 'no_show' | 'gone_cold' | 'lost' | 'unknown';
export type DealCategory = 'awaiting' | 'in_progress' | 'ready' | 'shipped' | 'post_delivery' | 'problem' | 'other';

export function categorizeLeadStatus(status: string | null): LeadCategory {
  if (!status || status === '-None-' || status === 'Registered' || status === 'Not Contacted' || status === 'Booked In') return 'pre_purchase';
  if (LEAD_PRE_PURCHASE.includes(status)) return 'pre_purchase';
  if (LEAD_DEMO_DONE.includes(status)) return 'demo_done';
  if (LEAD_PURCHASED.includes(status)) return 'purchased';
  if (LEAD_NO_SHOW.includes(status)) return 'no_show';
  if (LEAD_GONE_COLD.includes(status)) return 'gone_cold';
  if (LEAD_LOST.includes(status)) return 'lost';
  return 'unknown';
}

export function categorizeDealStage(stage: string): DealCategory {
  if (DEAL_AWAITING.includes(stage)) return 'awaiting';
  if (DEAL_IN_PROGRESS.includes(stage)) return 'in_progress';
  if (DEAL_READY.includes(stage)) return 'ready';
  if (DEAL_SHIPPED.includes(stage)) return 'shipped';
  if (DEAL_POST_DELIVERY.includes(stage)) return 'post_delivery';
  if (DEAL_PROBLEM.includes(stage)) return 'problem';
  return 'other';
}

// --- Data caching (5 minutes) ---

interface CacheEntry<T> { data: T; expiry: number; }
let leadsCache: CacheEntry<ZohoLead[]> | null = null;
let dealsCache: CacheEntry<ZohoDeal[]> | null = null;
const CACHE_TTL = 5 * 60 * 1000;

export function clearZohoCache() { leadsCache = null; dealsCache = null; }

// --- Fetch functions ---

const LEAD_FIELDS = 'Full_Name,Email,Mobile,Phone,Status,Lead_Source,Country,City,Created_Time,Modified_Time,Owner';
const DEAL_FIELDS = 'Event,Deal_Name,Stage,Email,Phone,Country,Total_Order_Value,Contact_Name,Pipeline,Refractive_Magnification,Lighting_Selection,Loupes_Type,Payment_Authorisation_Date,Delivery_Window,Created_Time,Modified_Time,Owner';

// Search has a finite result window. Use disjoint creation dates, splitting
// busy intervals before reaching the API limit. Never cache a partial result.
// `since` (epoch seconds) stops the walk early when only recent records matter.
async function ownerRecords<T extends ZohoLead | ZohoDeal>(module: 'Leads' | 'Deals', fields: string, scope = '(Owner.name:equals:James Rodger)', since = 0): Promise<T[]> {
  const stamp = (seconds: number) => new Date(seconds * 1000).toISOString().replace('.000Z', '+00:00');
  async function interval(from: number, to: number): Promise<T[]> {
    const criteria = `(${scope}and((Created_Time:greater_equal:${stamp(from)})and(Created_Time:less_than:${stamp(to)})))`;
    const rows: T[] = [];
    for (let page = 1; page <= 9; page++) {
      const params = new URLSearchParams({ criteria, fields, per_page: '200', page: String(page) });
      const result = await zohoFetch(`/crm/v6/${module}/search?${params}`);
      if (!Object.keys(result).length && page === 1) return [];
      const info = result.info as { more_records?: boolean } | undefined;
      if (!Array.isArray(result.data) || typeof info?.more_records !== 'boolean') {
        throw new Error(`Invalid Zoho ${module} page ${page}`);
      }
      rows.push(...result.data);
      if (!info.more_records) return rows;
    }
    if (to - from <= 1) throw new Error('Zoho search window exhausted');
    const mid = Math.floor((from + to) / 2);
    return [...await interval(mid, to), ...await interval(from, mid)];
  }

  const records = new Map<string, T>();
  let end = Math.floor(Date.now() / 1000) + 1;
  for (let year = new Date().getUTCFullYear(); end > since; year--) {
    const start = Math.max(since, year <= 2022 ? 0 : Date.UTC(year, 0, 1) / 1000);
    for (const row of await interval(start, end)) records.set(row.id, row);
    end = start;
  }
  return Array.from(records.values());
}

let loadingLeads: Promise<ZohoLead[]> | undefined;
let loadingDeals: Promise<ZohoDeal[]> | undefined;

export async function fetchAllJamesLeads(): Promise<ZohoLead[]> {
  if (leadsCache && Date.now() < leadsCache.expiry) return leadsCache.data;
  return loadingLeads ??= ownerRecords<ZohoLead>('Leads', LEAD_FIELDS).then(data => {
    leadsCache = { data, expiry: Date.now() + CACHE_TTL };
    return data;
  }).finally(() => { loadingLeads = undefined; });
}

export async function fetchAllJamesDeals(): Promise<ZohoDeal[]> {
  if (dealsCache && Date.now() < dealsCache.expiry) return dealsCache.data;
  return loadingDeals ??= Promise.all([
    ownerRecords<ZohoDeal>('Deals', DEAL_FIELDS, `(Owner:equals:${james})`),
    ownerRecords<ZohoDeal>('Deals', DEAL_FIELDS, `((Owner:equals:${priyam})and(Event:equals:${box}))`),
  ]).then(groups => {
    const data = Array.from(new Map(groups.flat().filter(d => category(d.Owner?.id, d.Event)).map(d => [d.id, d])).values());
    dealsCache = { data, expiry: Date.now() + CACHE_TTL };
    return data;
  }).finally(() => { loadingDeals = undefined; });
}

/** Deals created since `since` (epoch seconds) that match a Zoho search scope. */
export function fetchDealsInScope(scope: string, since: number): Promise<ZohoDeal[]> {
  return ownerRecords<ZohoDeal>('Deals', DEAL_FIELDS, scope, since);
}

// --- Month filtering helpers ---

export function isInMonth(dateStr: string, year: number, month: number): boolean {
  const d = new Date(dateStr);
  return d.getFullYear() === year && d.getMonth() === month;
}

export function filterLeadsByStatusAndMonth(leads: ZohoLead[], status: string, year: number, month: number): ZohoLead[] {
  return leads.filter(l => l.Status === status && isInMonth(l.Modified_Time, year, month));
}

export function filterDealsByStageAndMonth(deals: ZohoDeal[], stage: string | string[], year: number, month: number): ZohoDeal[] {
  const stages = Array.isArray(stage) ? stage : [stage];
  return deals.filter(d => stages.includes(d.Stage) && isInMonth(d.Modified_Time, year, month));
}

export function currentAtStage(leads: ZohoLead[], status: string): ZohoLead[] {
  return leads.filter(l => l.Status === status);
}

export function currentDealsAtStage(deals: ZohoDeal[], stages: string[]): ZohoDeal[] {
  return deals.filter(d => stages.includes(d.Stage));
}

export function getDealValue(deal: ZohoDeal): number {
  const val = deal.Total_Order_Value;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return parseFloat(val) || 0;
  return 0;
}

// --- Manufacturing timeline ---

export function getProductType(deal: ZohoDeal): string {
  const mag = deal.Refractive_Magnification;
  if (!mag || mag === '-None-') return 'Unknown';
  if (mag === 'MagniFlex') return 'MagniFlex';
  return `${mag} Refractive`;
}

export function getTargetWeeks(deal: ZohoDeal): number {
  const mag = deal.Refractive_Magnification;
  if (mag === 'MagniFlex') return 20;
  return 12; // All Refractive models
}

export function getMfgWeeksElapsed(deal: ZohoDeal): number {
  const startDate = deal.Payment_Authorisation_Date || deal.Created_Time;
  if (!startDate) return 0;
  const days = Math.floor((Date.now() - new Date(startDate).getTime()) / 86400000);
  return Math.floor(days / 7);
}

export type MfgStatus = 'on_track' | 'approaching' | 'overdue';

export function getMfgStatus(deal: ZohoDeal): { status: MfgStatus; weeksElapsed: number; targetWeeks: number; product: string } {
  const target = getTargetWeeks(deal);
  const elapsed = getMfgWeeksElapsed(deal);
  const product = getProductType(deal);
  const warnAt = target - 2;

  let status: MfgStatus = 'on_track';
  if (elapsed >= target) status = 'overdue';
  else if (elapsed >= warnAt) status = 'approaching';

  return { status, weeksElapsed: elapsed, targetWeeks: target, product };
}

export function getLeadPhone(lead: ZohoLead): string | null {
  return lead.Mobile || lead.Phone || null;
}

export function isZohoConfigured(): boolean {
  return !!(process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET && process.env.ZOHO_REFRESH_TOKEN);
}

// --- Cross-referencing helpers ---

export type CrmMatchStatus = 'ordered' | 'in_pipeline' | 'demo_done' | 'no_show' | 'gone_cold' | 'direct_booking' | 'pending';

export function matchEmailToCrm(
  email: string,
  leadsByEmail: Map<string, ZohoLead>,
  dealsByEmail: Map<string, ZohoDeal>,
  daysSinceCall: number
): { status: CrmMatchStatus; stage: string | null; value: number | null } {
  const e = email.toLowerCase();

  // Check deals first (they ordered)
  const deal = dealsByEmail.get(e);
  if (deal) {
    if (isOrder(deal)) {
      return { status: 'ordered', stage: deal.Stage, value: getDealValue(deal) };
    }
    return { status: 'in_pipeline', stage: deal.Stage, value: getDealValue(deal) };
  }

  // Check leads
  const lead = leadsByEmail.get(e);
  if (lead) {
    const cat = categorizeLeadStatus(lead.Status);
    if (cat === 'purchased') return { status: 'pending', stage: null, value: null };
    if (cat === 'demo_done') return { status: 'demo_done', stage: lead.Status, value: null };
    if (cat === 'no_show') return { status: 'no_show', stage: 'No Show', value: null };
    if (cat === 'gone_cold') return { status: 'gone_cold', stage: lead.Status, value: null };
    return { status: 'in_pipeline', stage: lead.Status || 'Registered', value: null };
  }

  // Not in CRM at all
  if (daysSinceCall <= 30) return { status: 'pending', stage: null, value: null };
  return { status: 'direct_booking', stage: null, value: null };
}

// --- Lead lookup + Note creation (used by debrief auto-push) ---

// Zoho's Stage_History related list — one entry per stage transition.
// Newest first. Each entry looks like: { id, Stage, Modified_Time, Duration_Days, Modified_By, ... }
// The Modified_Time on each entry is when the deal ENTERED that stage.
export interface StageHistoryEntry {
  id: string;
  Stage: string;
  Modified_Time: string;
  Duration_Days?: number;
  Modified_By?: { name: string; id: string };
}

// Zoho requires `fields` on the Stage_History related list. Modified_Time is
// when the deal entered that stage; Stage_Duration_Calendar_Days is available
// but not needed for our use case.
/** As fetchStageHistory, but throws when Zoho can't be read. */
export async function loadStageHistory(dealId: string): Promise<StageHistoryEntry[]> {
  const data = await zohoFetch(`/crm/v6/Deals/${dealId}/Stage_History?fields=Stage,Modified_Time,Stage_Duration_Calendar_Days`);
  return (data.data as StageHistoryEntry[] | undefined) || [];
}

export async function fetchStageHistory(dealId: string): Promise<StageHistoryEntry[]> {
  if (!dealId) return [];
  try {
    return await loadStageHistory(dealId);
  } catch (err) {
    console.error('[Zoho] fetchStageHistory failed for', dealId, err);
    return [];
  }
}

// When did the deal enter `stage`? Returns the Modified_Time of the most
// recent history entry for that stage — that's the transition-in timestamp.
export function stageEntryDate(history: StageHistoryEntry[], stage: string): string | null {
  const entry = history.find(h => h.Stage === stage);
  return entry?.Modified_Time || null;
}

export async function searchLeadByEmail(email: string): Promise<ZohoLead | null> {
  if (!email) return null;
  try {
    const data = await zohoFetch(`/crm/v6/Leads/search?email=${encodeURIComponent(email)}&fields=${LEAD_FIELDS}`);
    const matches = (data.data as ZohoLead[] | undefined) || [];
    return matches[0] || null;
  } catch (err) {
    console.error('[Zoho] searchLeadByEmail failed:', err);
    return null;
  }
}

// Live lookup of a deal by email — bypasses the 5-min bulk deals cache so the
// caller can re-check a record that was previously classified as "Direct".
export async function searchDealByEmail(email: string): Promise<ZohoDeal | null> {
  if (!email) return null;
  try {
    const data = await zohoFetch(`/crm/v6/Deals/search?email=${encodeURIComponent(email)}&fields=${DEAL_FIELDS}`);
    const matches = ((data.data as ZohoDeal[] | undefined) || []).filter(d => category(d.Owner?.id, d.Event));
    return matches[0] || null;
  } catch (err) {
    console.error('[Zoho] searchDealByEmail failed:', err);
    return null;
  }
}

export async function searchLeadByName(name: string): Promise<ZohoLead | null> {
  if (!name) return null;
  try {
    const criteria = encodeURIComponent(`(Full_Name:equals:${name})`);
    const data = await zohoFetch(`/crm/v6/Leads/search?criteria=${criteria}&fields=${LEAD_FIELDS}`);
    const matches = (data.data as ZohoLead[] | undefined) || [];
    return matches[0] || null;
  } catch (err) {
    console.error('[Zoho] searchLeadByName failed:', err);
    return null;
  }
}

export async function addNoteToLead(leadId: string, title: string, content: string): Promise<boolean> {
  try {
    const data = await zohoPost(`/crm/v6/Leads/${leadId}/Notes`, {
      data: [{
        Note_Title: title,
        Note_Content: content,
      }],
    });
    type NoteResult = { code?: string; status?: string; message?: string };
    const results = (data.data as NoteResult[] | undefined) || [];
    const ok = results.some(r => r.code === 'SUCCESS' || r.status === 'success');
    if (!ok) console.error('[Zoho] addNoteToLead non-success:', JSON.stringify(data));
    return ok;
  } catch (err) {
    console.error('[Zoho] addNoteToLead failed:', err);
    return false;
  }
}

// A refund is still a historical order. A non-order is only a CRM match.
export function isOrder(deal: ZohoDeal): boolean {
  return deal.Stage !== 'Customers Not Ordered';
}

export function orderBreakdown(deals: ZohoDeal[]) {
  const counts = { 'Core e-commerce': 0, 'Upgrades': 0, 'Promotions': 0, 'Passive sales': 0 };
  for (const deal of deals) {
    const group = category(deal.Owner?.id, deal.Event);
    if (group && isOrder(deal)) counts[group]++;
  }
  return counts;
}

export function buildEmailMaps(leads: ZohoLead[], deals: ZohoDeal[]): {
  leadsByEmail: Map<string, ZohoLead>;
  dealsByEmail: Map<string, ZohoDeal>;
  ordersByEmail: Map<string, ZohoDeal>;
} {
  return { leadsByEmail: latestByEmail(leads), dealsByEmail: latestByEmail(deals), ordersByEmail: latestByEmail(deals.filter(isOrder)) };
}

export function latestByEmail<T extends ZohoLead | ZohoDeal>(records: T[]) {
  const map = new Map<string, T>();
  for (const row of records) {
    const key = row.Email?.trim().toLowerCase();
    if (!key) continue;
    const previous = map.get(key);
    if (!previous || Date.parse(row.Created_Time) > Date.parse(previous.Created_Time)) map.set(key, row);
  }
  return map;
}

// --- Phone lookup (ops: fill in missing customer phone numbers) ---
// Searches Leads, Contacts and Deals by email first, then by name, across all
// owners. Returns every distinct number found with where it came from, so the
// VA can see when two records disagree.

export interface PhoneHit {
  phone: string;
  module: 'Lead' | 'Contact' | 'Deal';
  field: string;
  recordName: string;
  recordId: string;
  matchedBy: 'email' | 'name';
  status: string | null;
}

const CONTACT_PHONE_FIELDS = ['Mobile', 'Phone', 'Home_Phone', 'Other_Phone'] as const;
const LEAD_PHONE_FIELDS = ['Mobile', 'Phone'] as const;

function normName(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[’'`.-]/g, '').replace(/\s+/g, ' ').trim();
}

type Rec = Record<string, unknown> & { id: string };

async function zohoSearch(module: string, query: string, fields: string): Promise<Rec[]> {
  const data = await zohoFetch(`/crm/v6/${module}/search?${query}&fields=${fields}&per_page=10`);
  return (data.data as Rec[] | undefined) || [];
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function collect(hits: PhoneHit[], rec: Rec, module: PhoneHit['module'], fields: readonly string[], matchedBy: PhoneHit['matchedBy']) {
  const recordName = str(rec.Full_Name) || str(rec.Deal_Name) || '';
  const status = str(rec.Status) || str(rec.Stage);
  for (const f of fields) {
    const phone = str(rec[f]);
    if (phone) hits.push({ phone, module, field: f, recordName, recordId: rec.id, matchedBy, status });
  }
}

export async function lookupPhones(name: string, email: string): Promise<{ hits: PhoneHit[]; found: string[]; errors: string[] }> {
  const hits: PhoneHit[] = [];
  const found: string[] = [];
  const errors: string[] = [];
  const leadFields = 'Full_Name,Email,Mobile,Phone,Status';
  const contactFields = 'Full_Name,Email,Mobile,Phone,Home_Phone,Other_Phone';
  const dealFields = 'Deal_Name,Email,Phone,Stage,Contact_Name';

  const safe = async <T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await fn(); } catch (err) {
      errors.push(`${label}: ${err instanceof Error ? err.message : 'failed'}`);
      return fallback;
    }
  };

  // Deals carry a Contact link; pull that contact's numbers too.
  const contactIdsSeen = new Set<string>();
  const addDeal = async (d: Rec, matchedBy: PhoneHit['matchedBy']) => {
    found.push(`Deal: ${str(d.Deal_Name) || d.id}${str(d.Stage) ? ` (${d.Stage})` : ''}`);
    collect(hits, d, 'Deal', ['Phone'], matchedBy);
    const contactId = (d.Contact_Name as { id?: string } | null)?.id;
    if (contactId && !contactIdsSeen.has(contactId)) {
      contactIdsSeen.add(contactId);
      const data = await safe('Contact by id', () => zohoFetch(`/crm/v6/Contacts/${contactId}?fields=${contactFields}`), {} as Record<string, unknown>);
      const c = ((data.data as Rec[] | undefined) || [])[0];
      if (c) {
        found.push(`Contact: ${str(c.Full_Name) || c.id} (via deal)`);
        collect(hits, c, 'Contact', CONTACT_PHONE_FIELDS, matchedBy);
      }
    }
  };

  // 1) By email
  if (email) {
    const q = `email=${encodeURIComponent(email)}`;
    const [leads, contacts, deals] = await Promise.all([
      safe('Leads by email', () => zohoSearch('Leads', q, leadFields), []),
      safe('Contacts by email', () => zohoSearch('Contacts', q, contactFields), []),
      safe('Deals by email', () => zohoSearch('Deals', q, dealFields), []),
    ]);
    for (const l of leads) { found.push(`Lead: ${str(l.Full_Name) || l.id}${str(l.Status) ? ` (${l.Status})` : ''}`); collect(hits, l, 'Lead', LEAD_PHONE_FIELDS, 'email'); }
    for (const c of contacts) { contactIdsSeen.add(c.id); found.push(`Contact: ${str(c.Full_Name) || c.id}`); collect(hits, c, 'Contact', CONTACT_PHONE_FIELDS, 'email'); }
    for (const d of deals) await addDeal(d, 'email');
  }

  // 2) By name — only if email found no number. Word search, then keep exact
  //    name matches only (accents, case and punctuation ignored).
  if (hits.length === 0 && name.trim().length >= 3) {
    const target = normName(name);
    const q = `word=${encodeURIComponent(name.trim())}`;
    const [leads, contacts, deals] = await Promise.all([
      safe('Leads by name', () => zohoSearch('Leads', q, leadFields), []),
      safe('Contacts by name', () => zohoSearch('Contacts', q, contactFields), []),
      safe('Deals by name', () => zohoSearch('Deals', q, dealFields), []),
    ]);
    for (const l of leads.filter(r => normName(str(r.Full_Name) || '') === target)) {
      found.push(`Lead: ${str(l.Full_Name)}${str(l.Status) ? ` (${l.Status})` : ''} [name match]`);
      collect(hits, l, 'Lead', LEAD_PHONE_FIELDS, 'name');
    }
    for (const c of contacts.filter(r => normName(str(r.Full_Name) || '') === target)) {
      contactIdsSeen.add(c.id);
      found.push(`Contact: ${str(c.Full_Name)} [name match]`);
      collect(hits, c, 'Contact', CONTACT_PHONE_FIELDS, 'name');
    }
    for (const d of deals.filter(r => normName(str(r.Deal_Name) || '').includes(target))) await addDeal(d, 'name');
  }

  return { hits, found, errors };
}
