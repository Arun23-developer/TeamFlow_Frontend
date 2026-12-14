'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiRequest, isUnauthorizedError, type PublicUser } from '@/lib/api';

interface ProtectedRouteProps {
  children: (user: PublicUser) => ReactNode;
}

/**
 * Gate protected client pages behind `/api/auth/me`, redirecting to `/login` on 401
 * before rendering any authenticated navigation or workspace controls.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const router = useRouter();
  const routerRef = useRef(router);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    let active = true;

    async function verifySession() {
      try {
        const { user: currentUser } = await apiRequest<{ user: PublicUser }>('/api/auth/me');
        if (!active) return;
        setUser(currentUser);
        setError(null);
        setChecking(false);
      } catch (err) {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          setUser(null);
          setChecking(true);
          routerRef.current.replace('/login');
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to verify your session.');
        setChecking(false);
      }
    }

    void verifySession();

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        void verifySession();
      }
    }

    window.addEventListener('pageshow', handlePageShow);
    return () => {
      active = false;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [attempt]);

  if (checking || (!user && !error)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 dark:bg-zinc-950">
        <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
          Checking session...
        </p>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 dark:bg-zinc-950">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm dark:border-red-900/60 dark:bg-zinc-900">
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error ?? 'Authentication required.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setChecking(true);
                setAttempt((prev) => prev + 1);
              }}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Retry
            </button>
            <Link
              href="/login"
              className="inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Go to Sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <Fragment key={user.id || user._id}>{children(user)}</Fragment>;
}
