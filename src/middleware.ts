import { NextRequest, NextResponse } from 'next/server';
import { cookieName, signedIn } from './lib/dashboard-session';

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const api = path.startsWith('/api/');
  const headers = { 'Cache-Control': 'private, no-store' };
  const deny = () => NextResponse.json({ error: 'Sign in required' }, { status: 401, headers });
  const allow = () => {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', headers['Cache-Control']);
    response.headers.set('X-Frame-Options', 'DENY');
    return response;
  };

  if (path.startsWith('/_next/static/') || path === '/logo.webp' || path === '/favicon.ico') return NextResponse.next();
  if (path === '/sign-in' && ['GET', 'HEAD'].includes(request.method)) return allow();

  // The Claude connector: discovery and token exchange are public by design, and
  // /api/mcp checks its own per-person token. Approving a connection is not
  // listed here, so it still needs a dashboard sign-in.
  if (path.startsWith('/.well-known/oauth-') || path === '/api/oauth/authorize') {
    return ['GET', 'HEAD'].includes(request.method) ? allow() : deny();
  }
  if (path === '/api/oauth/register' || path === '/api/oauth/token') return request.method === 'POST' ? allow() : deny();
  if (path === '/api/mcp') return allow();

  // Machine endpoints never accept a dashboard cookie as a service credential.
  if (path.startsWith('/api/cron/')) {
    const secret = process.env.CRON_SECRET;
    return secret && request.headers.get('authorization') === 'Bearer ' + secret ? allow() : deny();
  }
  if (path === '/api/telegram/webhook') {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    return secret && request.method === 'POST' && process.env.TELEGRAM_CHAT_ID &&
      request.headers.get('x-telegram-bot-api-secret-token') === secret ? allow() : deny();
  }

  const host = request.headers.get('host') || '';
  if (!['GET', 'HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if (!host || !origin || origin !== 'https://' + host && !(host.startsWith('localhost:') && origin === 'http://' + host)) {
      return NextResponse.json({ error: 'Invalid origin' }, { status: 403, headers });
    }
    if (path === '/api/session' && request.method === 'POST') return allow();
  }

  try {
    if (host && await signedIn(host, request.cookies.get(cookieName)?.value)) return allow();
  } catch {
    return NextResponse.json({ error: 'Session store unavailable' }, { status: 503, headers });
  }
  if (api) return deny();
  const url = request.nextUrl.clone();
  url.pathname = '/sign-in';
  url.search = '';
  // Sign-in accepts paths only. These two aliases reopen the selected Calls view.
  const view = path === '/calls' && request.nextUrl.searchParams.get('view');
  url.searchParams.set('next', view === 'board' || view === 'conversions' ? '/' + view : path);
  return NextResponse.redirect(url, { status: 303, headers });
}
