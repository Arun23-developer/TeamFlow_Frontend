import { Router } from 'express';
import { Session } from '../models/Session';
import { User } from '../models/User';
import {
  clearSessionCookie,
  getAuthTokenHash,
  getAuthUser,
  issueSessionCookie,
  readSessionToken,
  requireAuth,
} from '../middleware/auth';
import { hashPassword, hashSessionToken, verifyPassword } from '../utils/crypto';
import { HttpError, asyncHandler, serializeUser } from '../utils/http';

export const authRouter = Router();

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!name || name.length > 100) {
      throw new HttpError(400, 'Name must be between 1 and 100 characters');
    }
    if (!email || !email.includes('@')) {
      throw new HttpError(400, 'Valid email is required');
    }
    if (password.length < 6) {
      throw new HttpError(400, 'Password must be at least 6 characters');
    }

    const existing = await User.findOne({ email });
    if (existing) {
      throw new HttpError(409, 'Email is already registered');
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({ name, email, passwordHash });

    await issueSessionCookie(req, res, user);
    res.status(201).json({ user: serializeUser(user) });
  })
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      throw new HttpError(400, 'Email and password are required');
    }

    const user = await User.findOne({ email });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new HttpError(401, 'Invalid email or password');
    }

    await issueSessionCookie(req, res, user);
    res.status(200).json({ user: serializeUser(user) });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    res.status(200).json({ user: serializeUser(user) });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const tokenHash = getAuthTokenHash(req) ?? (() => {
      const rawToken = readSessionToken(req);
      return rawToken ? hashSessionToken(rawToken) : null;
    })();

    if (tokenHash) {
      await Session.deleteOne({ tokenHash });
    }

    clearSessionCookie(req, res);
    res.status(200).json({ message: 'Logged out' });
  })
);
