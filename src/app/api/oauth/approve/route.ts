import { NextRequest, NextResponse } from 'next/server';
import { approveRequest, originOf, takeRequest } from '@/lib/connector-auth';
import { currentUser } from '@/lib/current-user';

export async function POST(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const user = await currentUser(request);
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });

  const form = await request.formData();
  const id = String(form.get('id') || '');
  const approved = form.get('decision') === 'approve' ? await approveRequest(host, id, user) : null;
  const saved = approved?.request ?? await takeRequest(host, id);
  if (!saved) return NextResponse.redirect(new URL('/team/connect/expired', originOf(host)), 303);

  const back = new URL(saved.redirectUri);
  if (approved) back.searchParams.set('code', approved.code);
  else back.searchParams.set('error', 'access_denied');
  if (saved.state) back.searchParams.set('state', saved.state);
  back.searchParams.set('iss', originOf(host));
  return NextResponse.redirect(back, { status: 303, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
