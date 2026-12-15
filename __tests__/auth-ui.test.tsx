import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextRequest } from 'next/server';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthForm } from '@/components/AuthForm';
import { ProfileView } from '@/components/ProfileView';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import * as apiModule from '@/lib/api';
import { proxy } from '@/proxy';

const pushMock = vi.fn();
const replaceMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: refreshMock,
  }),
  usePathname: () => '/profile',
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function mockJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('TeamFlow Frontend Authentication UI', () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    refreshMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('redirects unauthenticated users to /login without flashing protected UI', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse(401, { error: 'Unauthorized' }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProtectedRoute>
        {(user) => <div>Secret Projects for {user.name}</div>}
      </ProtectedRoute>
    );

    expect(screen.getByText('Checking session...')).toBeTruthy();
    expect(screen.queryByText(/Secret Projects/)).toBeNull();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login');
    });
    expect(screen.queryByText(/Secret Projects/)).toBeNull();
  });

  it('renders protected content once /api/auth/me verifies the user', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(200, {
        user: {
          id: 'user-1',
          _id: 'user-1',
          name: 'Alice Chen',
          email: 'alice@teamflow.dev',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProtectedRoute>
        {(user) => <div>Workspace ready for {user.name}</div>}
      </ProtectedRoute>
    );

    await waitFor(() => {
      expect(screen.getByText('Workspace ready for Alice Chen')).toBeTruthy();
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('surfaces rate-limit 429 feedback when login is throttled', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse(429, {}));
    vi.stubGlobal('fetch', fetchMock);

    render(<AuthForm mode="login" />);

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: ' Alice@TeamFlow.dev ' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Too many attempts');
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ email: 'alice@teamflow.dev', password: 'wrong-pass' }),
      })
    );
  });

  it('submits registration and redirects to /projects', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(201, {
        user: {
          id: 'user-2',
          _id: 'user-2',
          name: 'Bob Rivera',
          email: 'bob@teamflow.dev',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<AuthForm mode="register" />);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Bob Rivera ' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'BOB@teamflow.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/projects');
    });
    expect(refreshMock).toHaveBeenCalled();
  });

  it('displays current user profile and triggers full-reload logout on Sign out', async () => {
    const reloadSpy = vi.spyOn(apiModule, 'redirectWithFullReload').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          user: {
            id: 'user-1',
            _id: 'user-1',
            name: 'Alice Chen',
            email: 'alice@teamflow.dev',
            createdAt: '2026-01-15T00:00:00.000Z',
          },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse(200, { message: 'Logged out' }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ProfileView />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Alice Chen' })).toBeTruthy();
    });
    expect(screen.getByText('user-1')).toBeTruthy();
    expect(screen.getByText('Member Since')).toBeTruthy();

    const signOutButtons = screen.getAllByRole('button', { name: 'Sign out' });
    expect(signOutButtons).toHaveLength(1);
    fireEvent.click(signOutButtons[0]);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/logout',
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
        })
      );
      expect(reloadSpy).toHaveBeenCalledWith('/login');
    });
  });

  it('surfaces logout failure without clearing the session when /api/auth/logout errors', async () => {
    const reloadSpy = vi.spyOn(apiModule, 'redirectWithFullReload').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          user: { id: 'user-1', name: 'Alice Chen', email: 'alice@teamflow.dev' },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse(500, { error: { message: 'Session revoke failed' } }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ProfileView />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Session revoke failed');
    });
    expect(reloadSpy).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Sign out' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('extracts nested backend error messages from { error: { code, message } } responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(401, {
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<AuthForm mode="login" />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alice@teamflow.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('Invalid email or password');
    });
  });

  it('validates registration name, 8-char length, and complexity before submitting', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<AuthForm mode="register" />);

    expect(
      screen.getByText('Use at least 8 characters with letters, numbers, and symbols.')
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bob' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bob@teamflow.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('8 and 128 characters');
    });

    for (const weakPassword of ['Password1', 'Password!', '12345678!', 'Password 1']) {
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: weakPassword } });
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toContain(
          'at least one letter, one number, and one symbol'
        );
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated proxy requests for /projects and /profile to /login', () => {
    const unauthProjects = proxy(new NextRequest('http://localhost:3000/projects'));
    expect(unauthProjects.status).toBe(307);
    expect(unauthProjects.headers.get('location')).toBe('http://localhost:3000/login');

    const unauthProfile = proxy(new NextRequest('http://localhost:3000/profile'));
    expect(unauthProfile.status).toBe(307);
    expect(unauthProfile.headers.get('location')).toBe('http://localhost:3000/login?next=%2Fprofile');

    const authReq = new NextRequest('http://localhost:3000/projects', {
      headers: { cookie: 'token=some-jwt-token' },
    });
    const authRes = proxy(authReq);
    expect(authRes.status).toBe(200);
    expect(authRes.headers.get('location')).toBeNull();

    const deepLinkReq = new NextRequest('http://localhost:3000/projects/proj-9?tab=tasks');
    const deepLinkRes = proxy(deepLinkReq);
    expect(deepLinkRes.status).toBe(307);
    expect(deepLinkRes.headers.get('location')).toBe(
      'http://localhost:3000/login?next=%2Fprojects%2Fproj-9%3Ftab%3Dtasks'
    );

    const prefetchReq = new NextRequest('http://localhost:3000/projects/proj-9', {
      headers: { 'next-router-prefetch': '1' },
    });
    const prefetchRes = proxy(prefetchReq);
    expect(prefetchRes.status).toBe(200);
    expect(prefetchRes.headers.get('location')).toBeNull();
  });

  it('recovers from transient network failures in ProtectedRoute via Retry', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          user: { id: 'user-1', name: 'Alice Chen', email: 'alice@teamflow.dev' },
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProtectedRoute>
        {(user) => <div>Recovered for {user.name}</div>}
      </ProtectedRoute>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Network error');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Recovered for Alice Chen')).toBeTruthy();
    });
  });

  it('does not render seeded demo accounts on /login and redirects to safe ?next after login', async () => {
    window.history.replaceState({}, '', '/login?next=%2Fprojects%2Fabc%3Ftab%3Ddashboard');
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(200, {
        user: { id: 'user-5', name: 'Eva Brooks', email: 'eva@teamflow.dev' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<AuthForm mode="login" />);

    expect(screen.queryByText(/Seeded Demo Accounts/i)).toBeNull();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'eva@teamflow.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/projects/abc?tab=dashboard');
      expect((screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement).disabled).toBe(
        false
      );
    });
  });
});
