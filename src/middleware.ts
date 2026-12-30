import { NextRequest, NextResponse } from 'next/server';

// The dashboard has no login by choice: anyone with the address can open it
// and use it. Only the machine endpoints below still need their own secret.
export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const headers = { 'Cache-Control': 'private, no-store' };
  const deny = () => NextResponse.json({ error: 'Not authorised' }, { status: 401, headers });
  const allow = () => {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', headers['Cache-Control']);
    response.headers.set('X-Frame-Options', 'DENY');
    // Keep customer details out of search engines.
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return response;
  };

  if (path.startsWith('/_next/static/') || path === '/logo.webp' || path === '/favicon.ico') return NextResponse.next();
  // Old bookmarks to the sign-in page.
  if (path === '/sign-in') return NextResponse.redirect(new URL('/', request.url), { status: 303, headers });

  if (path.startsWith('/api/cron/')) {
    const secret = process.env.CRON_SECRET;
    return secret && request.headers.get('authorization') === 'Bearer ' + secret ? allow() : deny();
  }
  if (path === '/api/telegram/webhook') {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    return secret && request.method === 'POST' && process.env.TELEGRAM_CHAT_ID &&
      request.headers.get('x-telegram-bot-api-secret-token') === secret ? allow() : deny();
  }

  // The Claude connector is called by Claude's servers, not a browser page.
  // /api/mcp checks its own per-person token.
  if (['/api/mcp', '/api/oauth/register', '/api/oauth/token'].includes(path)) return allow();

  // Other websites can't make changes through a visitor's browser.
  const host = request.headers.get('host') || '';
  if (!['GET', 'HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if (!host || !origin || origin !== 'https://' + host && !(host.startsWith('localhost:') && origin === 'http://' + host)) {
      return NextResponse.json({ error: 'Invalid origin' }, { status: 403, headers });
    }
  }
  return allow();
}
