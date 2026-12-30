import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_ID, REDIRECT_URIS } from '@/lib/connector-auth';

// Claude registers itself before connecting. Every registration gets the same
// public client id, because only Claude's callback address is ever accepted.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const uris: unknown = body?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || !uris.every(u => REDIRECT_URIS.includes(u))) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'Only Claude can connect to this dashboard.' }, { status: 400 });
  }
  return NextResponse.json({
    client_id: CLIENT_ID,
    client_name: 'Claude',
    redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }, { status: 201 });
}
