import type { NextFunction, Request, Response } from 'express';
import { Session } from '../models/Session';
import { User, type IUser } from '../models/User';
import { generateSessionToken, hashSessionToken } from '../utils/crypto';
import { HttpError, asyncHandler } from '../utils/http';

export const SESSION_COOKIE_NAME = 'teamflow_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface AuthContext {
  user: IUser;
  tokenHash: string;
}

const requestAuthMap = new WeakMap<Request, AuthContext>();

function isHttpsRequest(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0]?.trim() === 'https';
  }
  return Boolean(req.secure);
}

function cookieOptions(req: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: isHttpsRequest(req),
    maxAge: SESSION_TTL_MS,
  };
}

/** Retrieve the authenticated User for the current request, or throw 401. */
export function getAuthUser(req: Request): IUser {
  const ctx = requestAuthMap.get(req);
  if (!ctx) {
    throw new HttpError(401, 'Authentication required');
  }
  return ctx.user;
}

/** Retrieve the current session's hashed token, if authenticated. */
export function getAuthTokenHash(req: Request): string | null {
  return requestAuthMap.get(req)?.tokenHash ?? null;
}

/** Create a server-side session record in MongoDB and attach its cookie to the response. */
export async function issueSessionCookie(req: Request, res: Response, user: IUser): Promise<void> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await Session.create({
    tokenHash,
    userId: user._id,
    expiresAt,
  });

  res.cookie(SESSION_COOKIE_NAME, rawToken, cookieOptions(req));
}

/** Clear the session cookie on the client response. */
export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isHttpsRequest(req),
  });
}

/** Extract the raw session token from parsed cookies. */
export function readSessionToken(req: Request): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[SESSION_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Middleware requiring a valid, non-revoked server-side session and existing user. */
export const requireAuth = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const rawToken = readSessionToken(req);
    if (!rawToken) {
      throw new HttpError(401, 'Authentication required');
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = await Session.findOne({
      tokenHash,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      throw new HttpError(401, 'Invalid or expired session');
    }

    const user = await User.findById(session.userId);
    if (!user) {
      // Clean up orphaned session if user was deleted (e.g., between test cases).
      await Session.deleteOne({ _id: session._id });
      throw new HttpError(401, 'Invalid session user');
    }

    requestAuthMap.set(req, { user, tokenHash });
    next();
  }
);
