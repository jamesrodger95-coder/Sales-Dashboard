import { NextRequest, NextResponse } from 'next/server';
import { cookieName, sessionSeconds, signIn, signOut } from '@/lib/dashboard-session';

export async function POST(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const redirect = (path: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = '';
    return NextResponse.redirect(url, { status: 303, headers: { 'Cache-Control': 'private, no-store' } });
  };
  const cookie = { httpOnly: true, secure: true, sameSite: 'strict' as const, path: '/' };
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') ||
      Number(request.headers.get('content-length')) > 2048) {
    return new NextResponse(null, { status: 400 });
  }
  try {
    const form = await request.formData();
    if (form.get('action') === 'logout') {
      await signOut(host, request.cookies.get(cookieName)?.value);
      const result = redirect('/sign-in');
      result.cookies.set(cookieName, '', { ...cookie, maxAge: 0 });
      return result;
    }
    const user = String(form.get('user') || '').trim().toLowerCase();
    const token = await signIn(host, user, String(form.get('password') || '').trim());
    const next = String(form.get('next') || '');
    const target = /^\/(?!\/)[a-zA-Z0-9/-]*$/.test(next) && !next.startsWith('/api/') ? next : '/';
    if (!token) {
      const result = redirect('/sign-in');
      const url = new URL(result.headers.get('location')!);
      url.searchParams.set('error', '1');
      url.searchParams.set('next', target);
      result.headers.set('location', url.href);
      return result;
    }
    const result = redirect(target);
    result.cookies.set(cookieName, token, { ...cookie, maxAge: sessionSeconds });
    return result;
  } catch {
    return new NextResponse('Sign-in service unavailable. Please try again shortly.', { status: 503 });
  }
}
