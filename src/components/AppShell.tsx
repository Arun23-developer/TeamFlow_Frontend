'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { logoutUser, redirectWithFullReload, type PublicUser } from '@/lib/api';

interface AppShellProps {
  user: PublicUser | null;
  children: ReactNode;
}

/** Shared top navigation bar and page container for authenticated TeamFlow routes. */
export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError(null);
    const result = await logoutUser();
    if (!result.ok) {
      setLogoutError(result.error ?? 'Failed to sign out. Please try again.');
      setSigningOut(false);
      return;
    }
    setSigningOut(false);
    redirectWithFullReload('/login');
  }

  const isProjectsActive = pathname?.startsWith('/projects') ?? false;
  const isProfileActive = pathname?.startsWith('/profile') ?? false;

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/projects"
              className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-white"
            >
              TeamFlow
            </Link>
            <nav aria-label="Primary navigation" className="flex items-center gap-4 text-sm text-zinc-600 dark:text-zinc-400">
              <Link
                href="/projects"
                aria-current={isProjectsActive ? 'page' : undefined}
                className={`transition-colors hover:text-zinc-950 dark:hover:text-white ${
                  isProjectsActive ? 'font-medium text-indigo-600 dark:text-indigo-400' : ''
                }`}
              >
                Projects
              </Link>
              {user && (
                <Link
                  href="/profile"
                  aria-current={isProfileActive ? 'page' : undefined}
                  className={`transition-colors hover:text-zinc-950 dark:hover:text-white ${
                    isProfileActive ? 'font-medium text-indigo-600 dark:text-indigo-400' : ''
                  }`}
                >
                  Profile
                </Link>
              )}
            </nav>
          </div>
          {user && (
            <div className="flex items-center gap-4">
              <Link
                href="/profile"
                className="text-sm text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
              >
                {user.name} <span className="hidden sm:inline">({user.email})</span>
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {signingOut ? 'Signing out...' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {logoutError && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            <span>{logoutError}</span>
            <button
              type="button"
              onClick={() => setLogoutError(null)}
              className="shrink-0 text-xs font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
