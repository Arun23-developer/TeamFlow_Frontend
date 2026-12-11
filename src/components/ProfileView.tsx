'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { logoutUser, type PublicUser } from '@/lib/api';

/** Authenticated current-user profile view backed by `/api/auth/me`. */
export function ProfileView() {
  return (
    <ProtectedRoute>
      {(user) => <ProfileDetails user={user} />}
    </ProtectedRoute>
  );
}

function ProfileDetails({ user }: { user: PublicUser }) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    await logoutUser();
    router.push('/login');
    router.refresh();
  }

  return (
    <AppShell user={user}>
      <div className="mb-6">
        <Link
          href="/projects"
          className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
        >
          ← Back to Projects
        </Link>
      </div>

      <div className="mx-auto max-w-2xl rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Account Profile
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {user.name}
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{user.email}</p>
          </div>

          <span className="inline-flex w-fit items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            Active Session
          </span>
        </div>

        <dl className="mt-8 divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
          <div className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Full Name</dt>
            <dd className="text-zinc-900 dark:text-zinc-100">{user.name}</dd>
          </div>
          <div className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Email Address</dt>
            <dd className="text-zinc-900 dark:text-zinc-100">{user.email}</dd>
          </div>
          <div className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">User ID</dt>
            <dd className="font-mono text-xs text-zinc-700 dark:text-zinc-300">
              {user.id || user._id}
            </dd>
          </div>
          {user.createdAt && (
            <div className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between">
              <dt className="font-medium text-zinc-500 dark:text-zinc-400">Member Since</dt>
              <dd className="text-zinc-900 dark:text-zinc-100">
                {new Date(user.createdAt).toLocaleDateString()}
              </dd>
            </div>
          )}
        </dl>

        <div className="mt-8 flex flex-wrap items-center justify-end gap-3 border-t border-zinc-200 pt-6 dark:border-zinc-800">
          <Link
            href="/projects"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            View Projects
          </Link>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
          >
            {signingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>
      </div>
    </AppShell>
  );
}
