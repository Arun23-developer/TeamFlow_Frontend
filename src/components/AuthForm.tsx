'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useLayoutEffect, useState, type FormEvent } from 'react';
import { ApiError, apiRequest, type PublicUser } from '@/lib/api';

interface AuthFormProps {
  mode: 'login' | 'register';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEMO_ACCOUNTS = [
  {
    name: 'Alice Chen',
    email: 'alice@teamflow.dev',
    password: 'Password123!',
    roles: 'P1 Owner · P2 Member',
  },
  {
    name: 'Bob Patel',
    email: 'bob@teamflow.dev',
    password: 'Password123!',
    roles: 'P1 Member · P2 Owner',
  },
  {
    name: 'Carol Diaz',
    email: 'carol@teamflow.dev',
    password: 'Password123!',
    roles: 'P1 Member · P2 Member',
  },
  {
    name: 'David Kim',
    email: 'david@teamflow.dev',
    password: 'Password123!',
    roles: 'P1 Member only',
  },
  {
    name: 'Eva Brooks',
    email: 'eva@teamflow.dev',
    password: 'Password123!',
    roles: 'P2 Member only',
  },
] as const;

function resolveSafeRedirectTarget(): string {
  if (typeof window === 'undefined') {
    return '/projects';
  }
  const nextParam = new URLSearchParams(window.location.search).get('next');
  if (
    nextParam &&
    nextParam.startsWith('/') &&
    !nextParam.startsWith('//') &&
    !/^\/login(\?|$)/.test(nextParam)
  ) {
    return nextParam;
  }
  return '/projects';
}

/** Shared sign-in and registration form authenticating via TeamFlow session cookies. */
export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';

  // Reset form state when hidden by Next.js Activity boundaries across route transitions.
  useLayoutEffect(() => {
    return () => {
      setSubmitting(false);
      setPassword('');
      setError(null);
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (isRegister && (trimmedName.length < 2 || trimmedName.length > 80)) {
      setError('Name must be between 2 and 80 characters.');
      return;
    }
    if (!EMAIL_PATTERN.test(normalizedEmail) || normalizedEmail.length > 254) {
      setError('Please enter a valid email address.');
      return;
    }
    if (isRegister) {
      if (password.length < 8 || password.length > 128) {
        setError('Password must be between 8 and 128 characters.');
        return;
      }
      if (password.trim().length === 0) {
        setError('Password cannot be only whitespace.');
        return;
      }
    } else if (!password || password.length > 128) {
      setError('Email and password are required.');
      return;
    }

    setSubmitting(true);

    try {
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const body = isRegister
        ? { name: trimmedName, email: normalizedEmail, password }
        : { email: normalizedEmail, password };
      await apiRequest<{ user: PublicUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const destination = resolveSafeRedirectTarget();
      setPassword('');
      setSubmitting(false);
      router.push(destination);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the authentication server.');
      }
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-zinc-950">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-6">
          <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            TeamFlow
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {isRegister ? 'Create your account' : 'Sign in to your workspace'}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {isRegister
              ? 'Start managing projects and team tasks.'
              : 'Enter your credentials to access your team projects.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister && (
            <div>
              <label
                htmlFor={nameId}
                className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Name
              </label>
              <input
                id={nameId}
                name="name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alice Chen"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          )}

          <div>
            <label
              htmlFor={emailId}
              className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Email
            </label>
            <input
              id={emailId}
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alice@teamflow.dev"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div>
            <label
              htmlFor={passwordId}
              className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Password
            </label>
            <input
              id={passwordId}
              name="password"
              type="password"
              required
              minLength={isRegister ? 8 : undefined}
              maxLength={128}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            {isRegister && (
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Use at least 8 characters.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting
              ? isRegister
                ? 'Creating account...'
                : 'Signing in...'
              : isRegister
                ? 'Create account'
                : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
          {isRegister ? (
            <>
              Already have an account?{' '}
              <Link
                href="/login"
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to TeamFlow?{' '}
              <Link
                href="/register"
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Create an account
              </Link>
            </>
          )}
        </p>

        {!isRegister && (
          <section
            aria-label="Seeded demo accounts"
            className="mt-6 rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950/60"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-700 dark:text-zinc-300">
                Seeded Demo Accounts
              </h2>
              <code className="rounded bg-zinc-200/80 px-2 py-0.5 text-xs font-medium text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                Password123!
              </code>
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Select a seeded user to populate the login fields:
            </p>
            <div className="mt-2.5 grid gap-1.5">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(account.password);
                    setError(null);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-left text-xs transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/40"
                >
                  <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                    {account.name}{' '}
                    <span className="font-normal text-zinc-500 dark:text-zinc-400">
                      ({account.email})
                    </span>
                  </span>
                  <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {account.roles}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
