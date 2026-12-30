export const dynamic = 'force-dynamic';
export const maxDuration = 60;
import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/current-user';
import {
  HandoverError, MAX_TEXT, completeItem, confirmDraft, discardDraft, getDraft, listHandovers, listOpen, reopenItem, saveDraft, updateItem,
} from '@/lib/handover';
import { parseHandover } from '@/lib/handover-parse';
import { isPersonId, isYmd, ukDate } from '@/lib/handover-shared';

const fail = (err: unknown) => {
  if (err instanceof HandoverError) return NextResponse.json({ error: err.message }, { status: 400 });
  console.error('[handover]', err);
  return NextResponse.json({ error: 'Could not reach the handover store. Nothing was changed. Try again shortly.' }, { status: 503 });
};

// GET /api/handover - my draft, open items and recent handovers
export async function GET(request: NextRequest) {
  try {
    const me = await currentUser(request);
    if (!me) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
    const [draft, open, recent] = await Promise.all([getDraft(me), listOpen(), listHandovers()]);
    return NextResponse.json({ me, draft, open, recent });
  } catch (err) { return fail(err); }
}

// POST /api/handover - { action, ... }
export async function POST(request: NextRequest) {
  try {
    const me = await currentUser(request);
    if (!me) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? '');

    switch (body.action) {
      case 'sort': {
        const original = typeof body.text === 'string' ? body.text.trim() : '';
        if (!original) throw new HandoverError('Paste your update first.');
        if (original.length > MAX_TEXT) throw new HandoverError('That update is too long. Paste one shift at a time.');
        // Only James can add a handover for someone else.
        const author = me === 'james' && isPersonId(body.author) ? body.author : me;
        const shiftDate = isYmd(body.shiftDate) ? body.shiftDate : ukDate(Date.now());
        const { items, warning } = await parseHandover(original, author, shiftDate);
        const draft = await saveDraft(me, { author, shiftDate, source: 'dashboard', original, items });
        return NextResponse.json({ draft, warning });
      }
      case 'save-draft': {
        const draft = await getDraft(me);
        if (!draft || draft.id !== id) throw new HandoverError('This draft was already saved or replaced. Reload the page to see the latest.');
        return NextResponse.json({ draft: await saveDraft(me, { ...draft, shiftDate: String(body.shiftDate ?? draft.shiftDate), items: body.items }) });
      }
      case 'confirm': return NextResponse.json({ handover: await confirmDraft(me, id, body.items, body.shiftDate) });
      case 'discard': await discardDraft(me); return NextResponse.json({ ok: true });
      case 'complete': return NextResponse.json({ item: await completeItem(id, me) });
      case 'reopen': return NextResponse.json({ item: await reopenItem(id) });
      case 'update': return NextResponse.json({ item: await updateItem(id, { owner: body.owner, due: body.due }) });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) { return fail(err); }
}
