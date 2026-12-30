export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_ID, REDIRECT_URIS, originOf, resourceOf, saveRequest } from '@/lib/connector-auth';

const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const page = (body: string, status = 200, head = '') => new NextResponse(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}<title>Bryant Dental</title>` +
  `<body style="background:#0a0a0a;color:#fff;font:16px system-ui;padding:3rem;text-align:center">${body}</body></html>`, { status, headers });

export async function GET(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const q = request.nextUrl.searchParams;
  const redirectUri = q.get('redirect_uri') || '';
  const state = q.get('state') || '';
  if (q.get('client_id') !== CLIENT_ID || !REDIRECT_URIS.includes(redirectUri)) {
    return page('<p>This connection request isn&rsquo;t from Claude, so it was stopped.</p>', 400);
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

  // The dashboard's cookie is only sent when moving within the dashboard, so
  // load a page here first instead of redirecting straight on from Claude.
  const next = `/team/connect/${await saveRequest(host, { redirectUri, challenge, state })}`;
  return page(`<p><a style="color:#7dd3fc" href="${next}">Continue to Bryant Dental</a></p>`, 200, `<meta http-equiv="refresh" content="0;url=${next}">`);
}
