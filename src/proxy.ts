import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'token';

/**
 * Optimistically redirect requests for protected routes to `/login` when no session cookie exists.
 * Real cryptographic + revocation checks still happen on `/api/auth/me` and all protected API routes.
 */
export function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/projects', '/projects/:path*', '/profile', '/profile/:path*'],
};
