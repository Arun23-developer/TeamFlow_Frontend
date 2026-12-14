import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'token';

function isPrefetchRequest(request: NextRequest): boolean {
  const purpose = request.headers.get('purpose') || request.headers.get('sec-purpose');
  return Boolean(
    request.headers.get('next-router-prefetch') ||
      (purpose && purpose.toLowerCase().includes('prefetch'))
  );
}

/**
 * Optimistically redirect unauthenticated browser requests for protected routes to `/login`.
 * Preserves deep-link destination via `?next=` while skipping router prefetches.
 */
export function proxy(request: NextRequest) {
  if (isPrefetchRequest(request)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    const loginUrl = new URL('/login', request.url);
    const nextTarget = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    if (nextTarget && nextTarget !== '/projects') {
      loginUrl.searchParams.set('next', nextTarget);
    }
    return NextResponse.redirect(loginUrl);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    {
      source: '/projects/:path*',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
    {
      source: '/profile/:path*',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
