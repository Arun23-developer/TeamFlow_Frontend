export type TaskStatus = 'Backlog' | 'To Do' | 'In Progress' | 'Done';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';

export interface PopulatedUserRef {
  _id: string;
  name: string;
  email: string;
}

export type UserRef = string | PopulatedUserRef;

export interface PublicUser {
  id: string;
  _id?: string;
  name: string;
  email: string;
  createdAt?: string;
}

export interface ProjectMember {
  userId: UserRef;
  role: 'owner' | 'member';
}

export interface ProjectItem {
  _id: string;
  name: string;
  description: string;
  ownerId: UserRef;
  members: ProjectMember[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberProfile {
  id: string;
  role: 'owner' | 'member';
  name: string;
  email: string;
}

export interface TaskItem {
  _id: string;
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  assigneeId: UserRef | null;
  createdBy: UserRef;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CommentItem {
  _id: string;
  taskId: string;
  projectId: string;
  authorId: UserRef;
  body: string;
  createdAt: string;
}

export interface ActivityItem {
  _id: string;
  projectId: string;
  taskId?: string | { _id: string; title?: string; status?: string } | null;
  taskTitleSnapshot?: string | null;
  actorId: UserRef;
  action: string;
  previousValue?: unknown;
  newValue?: unknown;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

/** Extract the string ID from either a raw ID string or a populated user document. */
export function getUserRefId(ref: UserRef | null | undefined): string | null {
  if (!ref) return null;
  return typeof ref === 'string' ? ref : ref._id;
}

/** Resolve a display name from a populated user ref, falling back to a project member map. */
export function getUserRefName(
  ref: UserRef | null | undefined,
  memberNameById: Map<string, string>,
  fallback: string
): string {
  if (!ref) return fallback;
  if (typeof ref !== 'string') {
    return ref.name || memberNameById.get(ref._id) || fallback;
  }
  return memberNameById.get(ref) ?? fallback;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface DashboardAssigneeStat {
  userId: string | null;
  name: string;
  email: string | null;
  total: number;
  completed: number;
  overdue: number;
}

export interface DashboardTaskSummary {
  _id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
}

export interface ProjectDashboardResponse {
  project: {
    id: string;
    name: string;
    memberCount: number;
  };
  stats: {
    totalTasks: number;
    completedTasks: number;
    overdueTasks: number;
    unassignedTasks: number;
    assignedToMeCount: number;
    completionRate: number;
    byStatus: Record<TaskStatus, number>;
    byPriority: Record<TaskPriority, number>;
    byAssignee: DashboardAssigneeStat[];
  };
  assignedToMeTasks?: DashboardTaskSummary[];
  recentActivity: ActivityItem[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Return true when an error represents an unauthenticated 401 API response. */
export function isUnauthorizedError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 401;
}

/** Return true when an error represents a 403 Forbidden access-denied response. */
export function isForbiddenError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 403;
}

/** Return true when an error represents a 409 Conflict optimistic-concurrency response. */
export function isConflictError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 409;
}

/** Format API/network errors with clear access-denied context when applicable. */
export function formatErrorMessage(err: unknown, fallback: string): string {
  if (isForbiddenError(err)) {
    return err instanceof ApiError && !/^access denied/i.test(err.message)
      ? `Access denied: ${err.message}`
      : (err as Error).message;
  }
  return err instanceof Error ? err.message : fallback;
}

/** Perform a full browser navigation so client Activity/route caches are cleared on auth reset. */
export function redirectWithFullReload(path: string): void {
  window.location.assign(path);
}

/** Invalidate the current session on the backend, reporting non-401 failures clearly. */
export async function logoutUser(): Promise<{ ok: boolean; error?: string }> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    return { ok: true };
  } catch (err) {
    if (isUnauthorizedError(err)) {
      return { ok: true };
    }
    return {
      ok: false,
      error: formatErrorMessage(err, 'Unable to sign out right now. Please try again.'),
    };
  }
}

/** Execute a JSON request against the TeamFlow API with credentials included. */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      cache: 'no-store',
      credentials: 'include',
      ...init,
      headers,
    });
  } catch {
    throw new Error('Network error: Unable to reach the server. Please check your connection and try again.');
  }

  if (response.status === 204 || response.status === 205) {
    return {} as T;
  }

  const rawText = await response.text().catch(() => '');
  let payload: Record<string, unknown> | null = null;
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (parsed && typeof parsed === 'object') {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = null;
    }
  } else {
    payload = {};
  }

  if (!response.ok) {
    const errorObj =
      payload && typeof payload.error === 'object' && payload.error !== null
        ? (payload.error as Record<string, unknown>)
        : null;
    const errorCode = typeof errorObj?.code === 'string' ? errorObj.code : undefined;
    const serverMessage =
      payload && typeof payload.error === 'string'
        ? payload.error
        : typeof errorObj?.message === 'string'
          ? errorObj.message
          : payload && typeof payload.message === 'string'
            ? payload.message
            : null;
    const fallbackText =
      !serverMessage && payload === null && rawText.trim() && !rawText.trim().startsWith('<')
        ? rawText.trim().slice(0, 200)
        : null;
    const message =
      serverMessage ??
      fallbackText ??
      (response.status === 429
        ? 'Too many attempts. Please wait a moment and try again.'
        : `Request failed with status ${response.status}`);
    throw new ApiError(response.status, message, errorCode);
  }

  if (payload === null) {
    throw new ApiError(response.status, 'Received an unexpected non-JSON response from the server.');
  }

  return payload as T;
}
