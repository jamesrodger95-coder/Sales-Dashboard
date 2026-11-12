export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { readDoc, savePlan, setDone } from '@/lib/team';
import { isMemberId } from '@/lib/team-shared';

type Ctx = { params: { member: string } };

function unknownMember(member: string) {
  return NextResponse.json({ error: `Unknown team member: ${member}` }, { status: 404 });
}

function fail(err: unknown, status = 500) {
  console.error('[Team]', err);
  return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status });
}

// GET /api/team/[member] — plan + tick history
export async function GET(_req: NextRequest, { params }: Ctx) {
  if (!isMemberId(params.member)) return unknownMember(params.member);
  try {
    return NextResponse.json({ doc: await readDoc(params.member) });
  } catch (err) {
    return fail(err);
  }
}

// PUT /api/team/[member] — replace the plan: { role, tasks }
export async function PUT(req: NextRequest, { params }: Ctx) {
  if (!isMemberId(params.member)) return unknownMember(params.member);
  try {
    const body = await req.json();
    return NextResponse.json({ doc: await savePlan(params.member, body?.role, body?.tasks) });
  } catch (err) {
    return fail(err);
  }
}

// POST /api/team/[member] — tick/untick: { taskId, period, done }
export async function POST(req: NextRequest, { params }: Ctx) {
  if (!isMemberId(params.member)) return unknownMember(params.member);
  let body: { taskId?: unknown; period?: unknown; done?: unknown };
  try { body = await req.json(); } catch { return fail(new Error('Invalid JSON'), 400); }
  if (typeof body.taskId !== 'string' || typeof body.period !== 'string') {
    return fail(new Error('taskId and period are required'), 400);
  }
  try {
    return NextResponse.json({ doc: await setDone(params.member, body.taskId, body.period, !!body.done) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return fail(err, msg.startsWith('Invalid') || msg === 'Task not found' ? 400 : 500);
  }
}
