// Everything one person needs at the start of a shift. SERVER-ONLY.

import { getDueList } from './due';
import { listHandovers, listOpen } from './handover';
import { DUE_GROUPS, DUE_GROUP_LABEL, dayNumber, personName, ukDate, type PersonId } from './handover-shared';
import { readDoc } from './team';
import { flexibleWeeklyItems, isMemberId, itemsForDay, parseYmd } from './team-shared';

const PER_GROUP = 25;
const HOUR = 3600 * 1000;

export async function shiftBrief(person: PersonId) {
  const now = Date.now();
  const today = ukDate(now);
  const [recent, open, due] = await Promise.all([
    listHandovers({ since: now - 14 * 24 * HOUR, limit: 60 }), listOpen(), getDueList(person),
  ]);

  // Their own last handover marks the end of their last shift.
  const last = recent.find(h => h.author === person);
  const since = last ? Date.parse(last.createdAt) : now - 72 * HOUR;
  const handovers = recent.filter(h => h.author !== person && Date.parse(h.createdAt) >= since);

  const doc = isMemberId(person) ? await readDoc(person) : null;
  const day = parseYmd(today);
  const tasks = doc ? [...itemsForDay(doc, day, day), ...flexibleWeeklyItems(doc, day)].filter(i => !i.done) : [];

  return {
    person: personName(person),
    today,
    since: new Date(since).toISOString(),
    since_basis: last ? 'their last handover' : 'the last 3 days, as they have no handover in the past 2 weeks',
    team_problems: open.filter(i => i.category === 'problem'),
    handed_to_you: open.filter(i => i.owner === person)
      .map(i => ({ ...i, overdue: !!i.due && dayNumber(i.due) < dayNumber(today) })),
    follow_ups_due: DUE_GROUPS.flatMap(group => {
      const items = due.items.filter(i => i.group === group);
      return items.length ? [{ group: DUE_GROUP_LABEL[group], total: items.length, items: items.slice(0, PER_GROUP) }] : [];
    }),
    daily_tasks: tasks.map(i => ({ id: i.task.id, title: i.task.title, when: i.task.block, notes: i.task.notes, link: i.task.link, overdue: i.overdue })),
    handovers_since_last_shift: handovers.map(h => ({
      from: personName(h.author), shift: h.shiftDate,
      items: h.items.map(({ category, customer, text, owner, due }) => ({ category, customer, text, owner, due })),
    })),
    warnings: due.warnings,
  };
}
