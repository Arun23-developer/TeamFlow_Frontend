import type { NextRequest } from 'next/server';

const HOP_BY_HOP_REQUEST_HEADERS = [
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
  'forwarded',
];

const HOP_BY_HOP_RESPONSE_HEADERS = [
  'transfer-encoding',
  'connection',
  'keep-alive',
  'set-cookie',
  'content-encoding',
  'content-length',
];

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

function isSafeApiPath(pathname: string): boolean {
  if (!pathname.startsWith('/api/')) {
    return false;
  }
  const segments = pathname.split('/');
  for (const segment of segments) {
    try {
      const decoded = decodeURIComponent(segment);
      if (decoded === '..' || decoded === '.') {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

async function proxyToBackend(request: NextRequest): Promise<Response> {
  const { pathname, search } = request.nextUrl;
  if (!isSafeApiPath(pathname)) {
    return Response.json(
      { error: { code: 'BAD_REQUEST', message: 'Invalid API proxy path.' } },
      { status: 400 }
    );
  }

  const apiUrl = (process.env.API_URL || 'http://localhost:5000').replace(/\/+$/, '');
  const targetUrl = `${apiUrl}${pathname}${search}`;

  const headers = new Headers(request.headers);
  const connectionHeader = headers.get('connection');
  if (connectionHeader) {
    for (const token of connectionHeader.split(',')) {
      const cleaned = token.trim();
      if (cleaned) headers.delete(cleaned);
    }
  }
  for (const name of HOP_BY_HOP_REQUEST_HEADERS) {
    headers.delete(name);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let bodyBuffer: ArrayBuffer | undefined;
  if (hasBody) {
    try {
      const raw = await request.arrayBuffer();
      if (raw.byteLength > 0) {
        bodyBuffer = raw;
      }
    } catch {
      return Response.json(
        { error: { code: 'INVALID_BODY', message: 'Unable to read request body.' } },
        { status: 400 }
      );
    }
  }

  let upstream: globalThis.Response;
  try {
    upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: bodyBuffer,
      cache: 'no-store',
      redirect: 'manual',
    });
  } catch {
    return Response.json(
      { error: { code: 'BAD_GATEWAY', message: 'Unable to reach the backend API server.' } },
      { status: 502 }
    );
  }

  const responseHeaders = new Headers();
  const upstreamConn = upstream.headers.get('connection');
  const dynamicConnHeaders = upstreamConn
    ? upstreamConn
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean)
    : [];

  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      !HOP_BY_HOP_RESPONSE_HEADERS.includes(lower) &&
      !dynamicConnHeaders.includes(lower)
    ) {
      responseHeaders.append(key, value);
    }
  });

  if (typeof upstream.headers.getSetCookie === 'function') {
    for (const cookie of upstream.headers.getSetCookie()) {
      responseHeaders.append('set-cookie', cookie);
    }
  } else {
    const singleCookie = upstream.headers.get('set-cookie');
    if (singleCookie) {
      responseHeaders.append('set-cookie', singleCookie);
    }
  }

  const hasNullBody = NULL_BODY_STATUSES.has(upstream.status) || request.method === 'HEAD';
  return new Response(hasNullBody ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxyToBackend;
export const POST = proxyToBackend;
export const PUT = proxyToBackend;
export const PATCH = proxyToBackend;
export const DELETE = proxyToBackend;
export const HEAD = proxyToBackend;
export const OPTIONS = proxyToBackend;
