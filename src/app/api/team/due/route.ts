export const dynamic = 'force-dynamic';
export const maxDuration = 60;
import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/current-user';
import { getDueList, isDueKey, setDueDone } from '@/lib/due';
import { isPersonId } from '@/lib/handover-shared';

// GET /api/team/due?person=claire - follow-ups due today
export async function GET(request: NextRequest) {
  const person = request.nextUrl.searchParams.get('person');
  if (person && !isPersonId(person)) return NextResponse.json({ error: 'Unknown person' }, { status: 400 });
  try {
    return NextResponse.json(await getDueList(person ? person as Parameters<typeof getDueList>[0] : undefined));
  } catch (err) {
    console.error('[team/due]', err);
    return NextResponse.json({ error: 'Follow-ups could not be loaded.' }, { status: 503 });
  }
}

// POST /api/team/due - { key, done }
export async function POST(request: NextRequest) {
  try {
    const me = currentUser(request);
    if (!me) return NextResponse.json({ error: 'Choose your name in the menu at the top of the page first.' }, { status: 400 });
    const body = await request.json().catch(() => ({}));
    if (!isDueKey(body.key)) return NextResponse.json({ error: 'Unknown follow-up' }, { status: 400 });
    await setDueDone(body.key, me, body.done !== false);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[team/due]', err);
    return NextResponse.json({ error: 'That tick was not saved. Try again shortly.' }, { status: 503 });
  }
}
