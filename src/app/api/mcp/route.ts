export const dynamic = 'force-dynamic';
export const maxDuration = 60;
import { NextRequest, NextResponse } from 'next/server';
import { connectorUser, originOf } from '@/lib/connector-auth';
import { handleRpc } from '@/lib/mcp-server';

// The Claude connector. Signs people in with their own token, never the
// dashboard cookie. See lib/mcp-server.ts for what it offers.
export async function POST(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const origin = request.headers.get('origin');
  if (origin && ![originOf(host), 'https://claude.ai', 'https://claude.com'].includes(origin)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  let user;
  try {
    user = await connectorUser(host, request.headers.get('authorization'));
  } catch {
    return NextResponse.json({ error: 'Sign-in store unavailable' }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: 'Sign in required' }, {
      status: 401,
      headers: { 'WWW-Authenticate': `Bearer resource_metadata="${originOf(host)}/.well-known/oauth-protected-resource/api/mcp"` },
    });
  }

  let message: unknown;
  try { message = await request.json(); } catch {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } }, { status: 400 });
  }
  const reply = await handleRpc(message, user, originOf(host));
  return reply ? NextResponse.json(reply, { headers: { 'Cache-Control': 'no-store' } }) : new NextResponse(null, { status: 202 });
}

// No server-sent events or sessions, which the protocol allows.
const notAllowed = () => new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
export { notAllowed as GET, notAllowed as DELETE };
