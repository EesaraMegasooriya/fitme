import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'fitme_session';
const PUBLIC = ['/sign-in', '/sign-up', '/forgot-password', '/reset-password'];

/**
 * Optimistic route guard: redirects visitors without a session cookie to
 * sign-in. Real authorization happens on the API for every request.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has(SESSION_COOKIE);
  const isPublic = PUBLIC.some((p) => pathname.startsWith(p));
  if (!hasSession && !isPublic) {
    const url = new URL('/sign-in', req.url);
    if (pathname !== '/') url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }
  if (hasSession && isPublic) return NextResponse.redirect(new URL('/dashboard', req.url));
  if (pathname === '/') return NextResponse.redirect(new URL(hasSession ? '/dashboard' : '/sign-in', req.url));
  return NextResponse.next();
}

export const config = {
  // Skip API proxying, Next internals and static files.
  matcher: ['/((?!api|_next/static|_next/image|favicon.svg|.*\\.(?:png|jpg|jpeg|webp|svg|ico)$).*)'],
};
