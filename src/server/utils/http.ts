import type { NextFunction, Request, RequestHandler, Response } from 'express';
import mongoose, { Types } from 'mongoose';
import type { IUser } from '../models/User';

/** HTTP error carrying a status code for centralized Express error responses. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Wrap an async Express route handler so rejected promises forward to error middleware. */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** Parse and validate a MongoDB ObjectId string, throwing 400 when malformed. */
export function parseObjectId(value: unknown, label = 'ID'): Types.ObjectId {
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
    throw new HttpError(400, `Invalid ${label}`);
  }
  return new Types.ObjectId(value);
}

/** Escape regex metacharacters so user search terms match literally. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Public user representation exposed in API responses without sensitive fields. */
export interface PublicUser {
  id: string;
  _id: string;
  name: string;
  email: string;
}

/** Convert a User document into a safe public user object with `id`. */
export function serializeUser(user: IUser): PublicUser {
  const id = user._id.toString();
  return {
    id,
    _id: id,
    name: user.name,
    email: user.email,
  };
}

/** Express error-handling middleware translating domain and Mongoose errors to HTTP JSON. */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  void _next;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'name' in err &&
    (err.name === 'ValidationError' || err.name === 'CastError')
  ) {
    const message = err instanceof Error ? err.message : 'Invalid request data';
    res.status(400).json({ error: message });
    return;
  }

  if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
    res.status(409).json({ error: 'Resource already exists' });
    return;
  }

  res.status(500).json({ error: 'Internal server error' });
}
