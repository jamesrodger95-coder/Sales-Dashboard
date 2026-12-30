// Who is due what today. Fixed rules only, from the team's Sales Flow, so the
// same data always gives the same list. Pure functions: data comes from ./due.ts.
//
// Each customer shows at most one step per flow: the latest one that has come
// due. Ticking it hides it until the next step comes round.

import { LEAD_GONE_COLD } from './crm-stages';
import { scheduleFor } from './ops-schedules';
import type { MfgMilestones } from './ops-schedules';
import { addToYmd, dayNumber, fmtYmd, ukDate, type DueGroup, type DueItem, type PersonId } from './handover-shared';
import type { ZohoDeal, ZohoLead } from './zoho-client';

export interface Booking { id: string; name: string; email: string; phone: string | null; start: string }
export interface Tick { at: string; by: string }

export interface DueInput {
  leads: ZohoLead[];
  deals: ZohoDeal[];
  bookings: Booking[];
  /** Deal id → when it was dispatched to the customer. */
  dispatched: Map<string, string>;
  mfg: Map<string, MfgMilestones>;
  /** Due key → when it was ticked. */
  ticks: Map<string, Tick>;
  now: Date;
}

interface Step { day: number; id: string; title: string; detail?: string }

const EVERYONE: PersonId[] = ['claire', 'althea', 'karen', 'paul'];

// Zoho doesn't tell us yet which leads are dental and which are surgical, so
// both owners see these until that field is confirmed.
const LEAD_OWNERS: PersonId[] = ['claire', 'karen'];
const LEAD_SPLIT = 'Claire for dental, Karen for surgical.';

export const LEAD_STEPS: Step[] = [
  { day: 1, id: 'lead-1', title: 'Send the booking follow-up' },
  { day: 2, id: 'lead-2', title: 'Send Message 2: Dr Thomas magnification video' },
  { day: 4, id: 'lead-4', title: 'Send Message 3: follow-up', detail: 'Check both videos have been sent.' },
  { day: 7, id: 'lead-7', title: 'Send the video of how Refractives are made' },
  { day: 10, id: 'lead-10', title: 'Send Message 4: final booking chase' },
  { day: 24, id: 'lead-24', title: 'Send a clinician review video' },
  { day: 31, id: 'lead-end', title: 'Move to No Contact From Customer', detail: 'The full message flow has finished with no booking.' },
];
const LEAD_FLOW_MAX_DAYS = 60;

export const NO_SHOW_STEPS: Step[] = [
  { day: 0, id: 'no-show-0', title: 'Send No Show message 1' },
  { day: 1, id: 'no-show-1', title: 'Send No Show message 2' },
  { day: 2, id: 'no-show-2', title: 'Send a clinician review or wireless headlight video' },
];

export const MEASUREMENT_STEPS: Step[] = [
  { day: 0, id: 'measure-0', title: 'Send the welcome message and measurement guide', detail: 'The guide goes once the kit is dispatched or the customer is ready.' },
  { day: 3, id: 'measure-3', title: 'Send the kit arrival check' },
  { day: 7, id: 'measure-7', title: 'Send the measurements progress check' },
  { day: 12, id: 'measure-12', title: 'Send the gentle nudge for measurements' },
  { day: 17, id: 'measure-17', title: 'Send the final push for measurements' },
  { day: 20, id: 'measure-flag', title: 'Flag it and arrange a personal call or voice note', detail: 'All templates have been used. Stop sending them.' },
];

// The flow counts from delivery. Zoho only records dispatch, so allow five days.
const DELIVERY_DAYS = 5;
export const REVIEW_STEPS: Step[] = [
  { day: 4, id: 'review-delivery', title: 'Check it arrived; send the review and fitting call links' },
  { day: DELIVERY_DAYS + 28, id: 'review-4w', title: '4 weeks: ask for a review and referral' },
  { day: DELIVERY_DAYS + 56, id: 'review-8w', title: '8 weeks: review follow-up' },
  { day: DELIVERY_DAYS + 84, id: 'review-12w', title: '12 weeks: referral follow-up', detail: 'Include their referral link.' },
  { day: DELIVERY_DAYS + 140, id: 'review-20w', title: '20 weeks: final review follow-up' },
];
const REVIEW_LATE_LIMIT = 21;
/** Oldest dispatch that can still have a step due. */
export const REVIEW_WINDOW_DAYS = DELIVERY_DAYS + 140 + REVIEW_LATE_LIMIT;
export const DISPATCHED = 'Order Dispatched to Customer';
// Repairs and refunds are left out: those customers shouldn't be asked for a review.
export const REVIEW_STAGES = [
  DISPATCHED, 'No Response from Customer', 'Pending Fit Call',
  'Fit not confirmed - customer trialling', 'Loupes Fit', 'Customer Happy',
];
const HAPPY_STAGES = ['Loupes Fit', 'Customer Happy'];

const STAGE_MESSAGES: Record<string, Step> = {
  'Order Arrived': { day: 0, id: 'stage-arrived', title: 'Send "loupes finished production"', detail: 'Back from production, not yet with the customer.' },
  'Order Assembled': { day: 0, id: 'stage-assembled', title: 'Ask the customer to confirm their address', detail: 'For international orders, get a phone number for the courier.' },
};
const STAGE_MESSAGE_MAX_DAYS = 60;

const NEW_STATUSES = ['', '-None-', 'Registered', 'Not Contacted'];
const FIRST_CONTACT = 'First Contact Made';
const NO_SHOW = 'No Show';

/** The latest step whose day has come, or null before the first one. */
export function currentStep(steps: Step[], age: number): Step | null {
  let found: Step | null = null;
  for (const s of steps) if (s.day <= age) found = s;
  return found;
}

export const dueKey = (recordId: string, step: string) => `${recordId}|${step}`;

/** Every tick that could affect today's list, so they can be fetched in one go. */
export function tickKeys(input: Pick<DueInput, 'leads' | 'deals' | 'bookings' | 'now'>): string[] {
  const today = ukDate(input.now);
  const keys: string[] = [];
  for (const l of input.leads) {
    const status = l.Status || '';
    if (NEW_STATUSES.includes(status) && ageOf(l.Created_Time, today) <= 14) keys.push(dueKey(l.id, 'first-contact'));
    else if (status === FIRST_CONTACT && ageOf(l.Created_Time, today) <= LEAD_FLOW_MAX_DAYS) keys.push(...LEAD_STEPS.map(s => dueKey(l.id, s.id)), dueKey(l.id, 'booked'));
    else if (status === NO_SHOW && ageOf(l.Modified_Time, today) <= 7) keys.push(...NO_SHOW_STEPS.map(s => dueKey(l.id, s.id)), dueKey(l.id, 'booked'));
    else if (isYearly(l, today)) keys.push(dueKey(l.id, yearlyStep(today)));
  }
  for (const d of input.deals) {
    if (d.Stage === 'Awaiting Measurements') keys.push(...MEASUREMENT_STEPS.map(s => dueKey(d.id, s.id)));
    if (STAGE_MESSAGES[d.Stage]) keys.push(dueKey(d.id, STAGE_MESSAGES[d.Stage].id));
    if (REVIEW_STAGES.includes(d.Stage)) keys.push(dueKey(d.id, 'tracking'), ...REVIEW_STEPS.map(s => dueKey(d.id, s.id)));
  }
  for (const b of input.bookings) keys.push(dueKey(b.id, 'pre-call'));
  return keys;
}

const ageOf = (iso: string, today: string) => dayNumber(today) - dayNumber(ukDate(iso));
const yearlyStep = (today: string) => `yearly-${today.slice(0, 7)}`;
function isYearly(l: ZohoLead, today: string): boolean {
  if (!l.Status || !LEAD_GONE_COLD.includes(l.Status)) return false;
  const created = ukDate(l.Created_Time);
  return created.slice(5, 7) === today.slice(5, 7) && created.slice(0, 4) < today.slice(0, 4);
}

export function dueItems(input: DueInput): DueItem[] {
  const { leads, deals, bookings, dispatched, mfg, ticks, now } = input;
  const today = ukDate(now);
  const out: DueItem[] = [];

  const add = (group: DueGroup, owners: PersonId[], who: { customer: string; country?: string | null; phone?: string | null },
    key: string, title: string, dueDate: string, detail = '') => {
    if (ticks.has(key)) return;
    out.push({
      key, group, owners, title, detail, dueDate,
      customer: who.customer, country: who.country ?? null, phone: who.phone ?? null,
      daysLate: Math.max(0, dayNumber(today) - dayNumber(dueDate)),
    });
  };

  // Demos still to come, by email, so nobody chases someone who has booked.
  const upcoming = new Map<string, Booking>();
  for (const b of bookings) {
    const email = b.email.trim().toLowerCase();
    if (email && Date.parse(b.start) > now.getTime() && !upcoming.has(email)) upcoming.set(email, b);
  }

  for (const l of leads) {
    const who = { customer: l.Full_Name, country: l.Country, phone: l.Mobile || l.Phone };
    const status = l.Status || '';
    const created = ukDate(l.Created_Time);
    const age = ageOf(l.Created_Time, today);
    const booking = upcoming.get(l.Email?.trim().toLowerCase() || '');

    if (NEW_STATUSES.includes(status)) {
      if (age <= 14) add('new_leads', EVERYONE, who, dueKey(l.id, 'first-contact'), 'Call, add a CRM note and send Message 1', created, 'Then move to First Contact Made.');
    } else if (booking && ((status === FIRST_CONTACT && age <= LEAD_FLOW_MAX_DAYS) || (status === NO_SHOW && ageOf(l.Modified_Time, today) <= 7))) {
      add('demos', ['claire'], who, dueKey(l.id, 'booked'), 'Move to Virtual Demo Booked', today, `Their demo is in the calendar for ${fmtYmd(ukDate(booking.start))}. Stop the booking messages.`);
    } else if (status === FIRST_CONTACT && age <= LEAD_FLOW_MAX_DAYS) {
      const step = currentStep(LEAD_STEPS, age);
      if (step) add('lead_messages', LEAD_OWNERS, who, dueKey(l.id, step.id), step.title, addToYmd(created, step.day), [step.detail, LEAD_SPLIT].filter(Boolean).join(' '));
    } else if (status === NO_SHOW && ageOf(l.Modified_Time, today) <= 7) {
      // Count from the first message if it was ticked recently. Otherwise use the
      // last edit, which is the closest Zoho gives us to when they missed the call.
      const recent = (t?: Tick) => (t && ageOf(t.at, today) <= 14 ? t : undefined);
      const first = recent(ticks.get(dueKey(l.id, 'no-show-0')));
      const anchor = ukDate(first?.at ?? l.Modified_Time);
      const step = currentStep(NO_SHOW_STEPS, dayNumber(today) - dayNumber(anchor));
      if (step && !recent(ticks.get(dueKey(l.id, step.id)))) {
        ticks.delete(dueKey(l.id, step.id)); // an old tick from an earlier no-show
        add('no_shows', ['claire'], who, dueKey(l.id, step.id), step.title, addToYmd(anchor, step.day), 'Aim to rebook the demo.');
      }
    } else if (isYearly(l, today)) {
      add('yearly', ['paul', 'karen'], who, dueKey(l.id, yearlyStep(today)), 'Yearly re-contact', today, `First enquired ${fmtYmd(created)} ${created.slice(0, 4)}.`);
    }
  }

  for (const b of bookings) {
    const day = ukDate(b.start);
    if (Date.parse(b.start) > now.getTime() && dayNumber(day) - dayNumber(today) <= 1) {
      add('demos', ['claire'], { customer: b.name, phone: b.phone }, dueKey(b.id, 'pre-call'), 'Send the manufacturing and colours video', today, `Demo is ${day === today ? 'today' : 'tomorrow'}.`);
    }
  }

  for (const d of deals) {
    const who = { customer: d.Contact_Name?.name || d.Deal_Name, country: d.Country, phone: d.Phone };

    if (d.Stage === 'Awaiting Measurements') {
      const guide = ticks.get(dueKey(d.id, 'measure-0'));
      const anchor = ukDate(guide?.at ?? d.Created_Time);
      const step = currentStep(MEASUREMENT_STEPS, dayNumber(today) - dayNumber(anchor));
      const basis = guide ? 'Counted from when the guide was ticked as sent.' : 'Counted from the order date, as the guide has not been ticked as sent.';
      if (step) add('measurements', ['althea'], who, dueKey(d.id, step.id), step.title, addToYmd(anchor, step.day), [step.detail, step.day ? basis : ''].filter(Boolean).join(' '));
    }

    if (d.Stage === 'In Manufacturing') {
      const record = mfg.get(d.id);
      if (record?.startDate) {
        const start = ukDate(record.startDate);
        const weeks = Math.floor((dayNumber(today) - dayNumber(start)) / 7);
        const point = scheduleFor(d).filter(p => p.week <= weeks).pop();
        if (point && !record.entries[`week${point.week}`]?.sent) {
          add('production', ['claire'], who, `mfg:${dueKey(d.id, `week${point.week}`)}`, `Week ${point.week} update: ${point.label.toLowerCase()}`, addToYmd(start, point.week * 7), `Now in week ${weeks} of manufacturing.`);
        }
      }
    }

    const message = STAGE_MESSAGES[d.Stage];
    if (message && ageOf(d.Modified_Time, today) <= STAGE_MESSAGE_MAX_DAYS) {
      add('production', ['claire'], who, dueKey(d.id, message.id), message.title, ukDate(d.Modified_Time), message.detail);
    }

    const sentOn = dispatched.get(d.id);
    if (sentOn && REVIEW_STAGES.includes(d.Stage)) {
      const day = ukDate(sentOn);
      const age = dayNumber(today) - dayNumber(day);
      if (d.Stage === DISPATCHED && age <= 7) {
        add('production', ['claire'], who, dueKey(d.id, 'tracking'), 'Send the tracking number and onboarding link', day, 'Then hand over to Paul.');
      }
      const step = currentStep(REVIEW_STEPS, age);
      if (step && age - step.day <= REVIEW_LATE_LIMIT) {
        const check = HAPPY_STAGES.includes(d.Stage) ? '' : `Check they are happy with the fit first. Stage: ${d.Stage}.`;
        add('reviews', ['paul'], who, dueKey(d.id, step.id), step.title, addToYmd(day, step.day), [step.detail, step.id === 'review-delivery' ? '' : check].filter(Boolean).join(' '));
      }
    }
  }

  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.customer.localeCompare(b.customer));
}
