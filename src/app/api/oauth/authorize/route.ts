export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_ID, REDIRECT_URIS, originOf, resourceOf, saveRequest } from '@/lib/connector-auth';

export async function GET(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const q = request.nextUrl.searchParams;
  const redirectUri = q.get('redirect_uri') || '';
  const state = q.get('state') || '';
  if (q.get('client_id') !== CLIENT_ID || !REDIRECT_URIS.includes(redirectUri)) {
    return new NextResponse("This connection request isn't from Claude, so it was stopped.", { status: 400 });
  }

  const challenge = q.get('code_challenge') || '';
  const resource = q.get('resource');
  const error = q.get('response_type') !== 'code' ? 'unsupported_response_type'
    : q.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || state.length > 2000 ? 'invalid_request'
    : resource && resource.replace(/\/$/, '') !== resourceOf(host) ? 'invalid_target' : null;
  if (error) {
    const back = new URL(redirectUri);
    back.searchParams.set('error', error);
    if (state) back.searchParams.set('state', state);
    back.searchParams.set('iss', originOf(host));
    return NextResponse.redirect(back, { status: 303, headers: { 'Cache-Control': 'no-store' } });
  }

  const id = await saveRequest(host, { redirectUri, challenge, state });
  return NextResponse.redirect(`${originOf(host)}/team/connect/${id}`, { status: 303, headers: { 'Cache-Control': 'no-store' } });
}
