export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { isZohoConfigured, lookupPhones } from '@/lib/zoho-client';

// POST /api/ops/phone-lookup  { rows: [{ name, email }] }  (max 10 per call)
// The page sends the pasted list in small batches so no single request runs
// long enough to hit the serverless timeout.
const MAX_ROWS = 10;

export async function POST(req: NextRequest) {
  if (!isZohoConfigured()) {
    return NextResponse.json({ error: 'Zoho is not configured on this deployment' }, { status: 503 });
  }
  let body: { rows?: { name?: unknown; email?: unknown }[] };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, MAX_ROWS) : [];
  if (rows.length === 0) return NextResponse.json({ error: 'No rows' }, { status: 400 });

  const results = [];
  // Sequential within a batch — keeps us well under Zoho's concurrency limit.
  for (const r of rows) {
    const name = typeof r.name === 'string' ? r.name.slice(0, 200) : '';
    const email = typeof r.email === 'string' ? r.email.trim().slice(0, 200) : '';
    results.push({ name, email, ...(await lookupPhones(name, email)) });
  }
  return NextResponse.json({ results });
}
