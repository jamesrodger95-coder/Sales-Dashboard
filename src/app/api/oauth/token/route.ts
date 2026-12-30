import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_ID, exchangeCode, refreshTokens, resourceOf } from '@/lib/connector-auth';

export async function POST(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return fail('invalid_request');

  const form = new URLSearchParams(await request.text());
  const get = (k: string) => form.get(k) || '';
  if (get('client_id') !== CLIENT_ID) return fail('invalid_client', 401);
  const resource = get('resource');
  if (resource && resource.replace(/\/$/, '') !== resourceOf(host)) return fail('invalid_target');

  const grant = get('grant_type');
  if (grant !== 'authorization_code' && grant !== 'refresh_token') return fail('unsupported_grant_type');
  try {
    const tokens = grant === 'refresh_token'
      ? await refreshTokens(host, get('refresh_token'))
      : await exchangeCode(host, get('code'), get('code_verifier'), get('redirect_uri'));
    return tokens ? NextResponse.json(tokens, { headers: { 'Cache-Control': 'no-store' } }) : fail('invalid_grant');
  } catch (err) {
    console.error('[oauth/token]', err instanceof Error ? err.message : err);
    return fail('temporarily_unavailable', 503);
  }
}
