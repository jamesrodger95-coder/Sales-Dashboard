export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { readAllDocs } from '@/lib/team';

// GET /api/team — every team member's plan + tick history (for the overview).
export async function GET() {
  try {
    const members = await readAllDocs();
    return NextResponse.json({ members });
  } catch (err: unknown) {
    console.error('[Team GET]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
