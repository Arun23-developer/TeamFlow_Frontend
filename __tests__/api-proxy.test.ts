import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DELETE, GET, HEAD, POST } from '@/app/api/[...path]/route';
import { ApiError, apiRequest, logoutUser } from '@/lib/api';

describe('API Proxy Route Handler & Client HTTP Utilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('strips spoofed forwarding and encoding headers while preserving Set-Cookie', async () => {
    let forwardedHeaders: Headers | null = null;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      forwardedHeaders = new Headers(init?.headers);
      const resHeaders = new Headers({
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
        'Content-Length': '999',
      });
      resHeaders.append('Set-Cookie', 'token=abc; Path=/; HttpOnly');
      resHeaders.append('Set-Cookie', 'csrf=xyz; Path=/');
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: resHeaders,
        })
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.9',
        'X-Real-IP': '203.0.113.9',
        Forwarded: 'for=203.0.113.9',
        'Accept-Encoding': 'gzip, br',
      },
      body: JSON.stringify({ email: 'alice@teamflow.dev', password: 'Password123!' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(forwardedHeaders!.get('x-forwarded-for')).toBeNull();
    expect(forwardedHeaders!.get('x-real-ip')).toBeNull();
    expect(forwardedHeaders!.get('forwarded')).toBeNull();
    expect(forwardedHeaders!.get('accept-encoding')).toBeNull();

    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('content-length')).toBeNull();
    expect(res.headers.getSetCookie()).toHaveLength(2);
  });

  it('handles 204/304/HEAD null-body statuses, invalid traversal paths, and upstream 502s cleanly', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockRejectedValueOnce(new TypeError('connect ECONNREFUSED'));
    vi.stubGlobal('fetch', fetchMock);

    const res204 = await DELETE(new NextRequest('http://localhost:3000/api/projects/p1', { method: 'DELETE' }));
    expect(res204.status).toBe(204);

    const res304 = await GET(new NextRequest('http://localhost:3000/api/health'));
    expect(res304.status).toBe(304);

    const resHead = await HEAD(new NextRequest('http://localhost:3000/api/health', { method: 'HEAD' }));
    expect(resHead.status).toBe(200);

    const res502 = await GET(new NextRequest('http://localhost:3000/api/health'));
    expect(res502.status).toBe(502);

    const traversal = await GET(new NextRequest('http://localhost:3000/api/%2e%2e/secret'));
    expect(traversal.status).toBe(400);
  });

  it('surfaces non-JSON upstream errors and logout failures in lib/api utilities', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('<html>oops</html>', { status: 200 }))
      .mockResolvedValueOnce(new Response('Gateway Timeout', { status: 504 }))
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockRejectedValueOnce(new TypeError('Network down'));
    vi.stubGlobal('fetch', fetchMock);

    expect(await apiRequest('/api/test')).toEqual({});
    await expect(apiRequest('/api/test')).rejects.toBeInstanceOf(ApiError);
    await expect(apiRequest('/api/test')).rejects.toMatchObject({
      status: 504,
      message: 'Gateway Timeout',
    });

    // 401 on logout treats session as already cleared; network failure reports { ok: false }
    expect(await logoutUser()).toEqual({ ok: true });
    const netFail = await logoutUser();
    expect(netFail.ok).toBe(false);
    expect(netFail.error).toContain('Network error');
  });
});
