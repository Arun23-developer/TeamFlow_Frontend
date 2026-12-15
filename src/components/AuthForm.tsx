'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useLayoutEffect, useState, type FormEvent } from 'react';
import { ApiError, apiRequest, type PublicUser } from '@/lib/api';

interface AuthFormProps {
  mode: 'login' | 'register';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hasRequiredPasswordComplexity(password: string): boolean {
  return /[A-Za-z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9\s]/.test(password);
}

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
      if (!hasRequiredPasswordComplexity(password)) {
        setError('Password must include at least one letter, one number, and one symbol.');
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
              aria-describedby={isRegister ? `${passwordId}-hint` : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            {isRegister && (
              <p id={`${passwordId}-hint`} className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Use at least 8 characters with letters, numbers, and symbols.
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
      </div>
    </div>
  );
}
