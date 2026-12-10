'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import {
  ApiError,
  apiRequest,
  type ActivityItem,
  type CommentItem,
  type PaginationMeta,
  type ProjectItem,
  type ProjectMemberProfile,
  type PublicUser,
  type TaskItem,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/api';

const STATUS_OPTIONS: TaskStatus[] = ['Backlog', 'To Do', 'In Progress', 'In Review', 'Done'];
const PRIORITY_OPTIONS: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  Low: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  Medium: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  High: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  Critical: 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300',
};

/** Interactive project workspace supporting task creation, filtering, comments, activity, and RBAC members. */
export function ProjectWorkspace() {
  const router = useRouter();
  const params = useParams<{ projectId: string }>();
  const projectId = params.projectId;

  const [user, setUser] = useState<PublicUser | null>(null);
  const [project, setProject] = useState<ProjectItem | null>(null);
  const [members, setMembers] = useState<ProjectMemberProfile[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
  });
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'tasks' | 'activity' | 'members'>('tasks');

  // Task query controls
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  // Create task modal state
  const [showNewTaskModal, setShowNewTaskModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newStatus, setNewStatus] = useState<TaskStatus>('Backlog');
  const [newPriority, setNewPriority] = useState<TaskPriority>('Medium');
  const [newDueDate, setNewDueDate] = useState('');
  const [newAssigneeId, setNewAssigneeId] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  // Task comments drawer state
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Member invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);

  const isOwner = Boolean(user && project && project.ownerId === user.id);

  const buildTaskQuery = useCallback(() => {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    if (statusFilter) query.set('status', statusFilter);
    if (priorityFilter) query.set('priority', priorityFilter);
    if (overdueOnly) query.set('overdue', 'true');
    query.set('sortBy', sortBy);
    query.set('sortOrder', sortOrder);
    query.set('page', String(page));
    query.set('limit', '20');
    return query.toString();
  }, [search, statusFilter, priorityFilter, overdueOnly, sortBy, sortOrder, page]);

  const fetchTasks = useCallback(async () => {
    const data = await apiRequest<{ tasks: TaskItem[]; pagination: PaginationMeta }>(
      `/api/projects/${projectId}/tasks?${buildTaskQuery()}`
    );
    setTasks(data.tasks);
    setPagination(data.pagination);
  }, [projectId, buildTaskQuery]);

  const fetchActivity = useCallback(async () => {
    const data = await apiRequest<{ activities: ActivityItem[] }>(
      `/api/projects/${projectId}/activity`
    );
    setActivities(data.activities);
  }, [projectId]);

  const fetchMembers = useCallback(async () => {
    const data = await apiRequest<{ members: ProjectMemberProfile[] }>(
      `/api/projects/${projectId}/members`
    );
    setMembers(data.members);
  }, [projectId]);

  useEffect(() => {
    let active = true;

    async function loadProject() {
      try {
        const [
          { user: currentUser },
          { project: loadedProject },
          { members: loadedMembers },
          { activities: loadedActivities },
        ] = await Promise.all([
          apiRequest<{ user: PublicUser }>('/api/auth/me'),
          apiRequest<{ project: ProjectItem }>(`/api/projects/${projectId}`),
          apiRequest<{ members: ProjectMemberProfile[] }>(`/api/projects/${projectId}/members`),
          apiRequest<{ activities: ActivityItem[] }>(`/api/projects/${projectId}/activity`),
        ]);
        if (!active) return;
        setUser(currentUser);
        setProject(loadedProject);
        setMembers(loadedMembers);
        setActivities(loadedActivities);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace('/login');
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load project workspace');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProject();
    return () => {
      active = false;
    };
  }, [projectId, router]);

  useEffect(() => {
    if (!project) return;
    let active = true;

    async function loadTasks() {
      try {
        const data = await apiRequest<{ tasks: TaskItem[]; pagination: PaginationMeta }>(
          `/api/projects/${projectId}/tasks?${buildTaskQuery()}`
        );
        if (!active) return;
        setTasks(data.tasks);
        setPagination(data.pagination);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to refresh tasks');
      }
    }

    void loadTasks();
    return () => {
      active = false;
    };
  }, [project, projectId, buildTaskQuery]);

  async function handleCreateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreatingTask(true);

    try {
      const payload: Record<string, unknown> = {
        title: newTitle,
        description: newDescription,
        status: newStatus,
        priority: newPriority,
      };
      if (newDueDate) payload.dueDate = new Date(newDueDate).toISOString();
      if (isOwner && newAssigneeId) payload.assigneeId = newAssigneeId;

      await apiRequest<{ task: TaskItem }>(`/api/projects/${projectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setNewTitle('');
      setNewDescription('');
      setNewStatus('Backlog');
      setNewPriority('Medium');
      setNewDueDate('');
      setNewAssigneeId('');
      setShowNewTaskModal(false);

      await Promise.all([fetchTasks(), fetchActivity()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleStatusChange(task: TaskItem, nextStatus: TaskStatus) {
    setError(null);
    try {
      const { task: updated } = await apiRequest<{ task: TaskItem }>(
        `/api/projects/${projectId}/tasks/${task._id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ version: task.version, status: nextStatus }),
        }
      );
      setTasks((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
      if (selectedTask?._id === updated._id) {
        setSelectedTask(updated);
      }
      await fetchActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task');
      await fetchTasks();
    }
  }

  async function openTaskComments(task: TaskItem) {
    setSelectedTask(task);
    setError(null);
    try {
      const data = await apiRequest<{ comments: CommentItem[] }>(`/api/tasks/${task._id}/comments`);
      setComments(data.comments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load comments');
    }
  }

  async function handleAddComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTask) return;
    setPostingComment(true);
    setError(null);
    try {
      const { comment } = await apiRequest<{ comment: CommentItem }>(
        `/api/tasks/${selectedTask._id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ body: commentBody }),
        }
      );
      setComments((prev) => [...prev, comment]);
      setCommentBody('');
      await fetchActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post comment');
    } finally {
      setPostingComment(false);
    }
  }

  async function handleInviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviting(true);
    setError(null);
    try {
      await apiRequest(`/api/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail }),
      });
      setInviteEmail('');
      await fetchMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member');
    } finally {
      setInviting(false);
    }
  }

  async function handleRemoveMember(memberId: string) {
    setError(null);
    try {
      await apiRequest(`/api/projects/${projectId}/members/${memberId}`, {
        method: 'DELETE',
      });
      await Promise.all([fetchMembers(), fetchTasks()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  }

  const memberNameById = new Map(members.map((m) => [m.id, m.name]));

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

      {loading ? (
        <p className="text-sm text-zinc-500">Loading workspace...</p>
      ) : !project ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          {error ?? 'Project not found.'}
        </div>
      ) : (
        <>
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {project.name}
                </h1>
                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {isOwner ? 'Owner' : 'Member'}
                </span>
              </div>
              {project.description && (
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  {project.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowNewTaskModal(true)}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
            >
              + New Task
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="mb-6 flex gap-2 border-b border-zinc-200 dark:border-zinc-800">
            {(['tasks', 'activity', 'members'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`border-b-2 px-4 py-2 text-sm font-medium capitalize transition-colors ${
                  activeTab === tab
                    ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                    : 'border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {activeTab === 'tasks' && (
            <div className="space-y-6">
              <div className="grid gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-zinc-800 dark:bg-zinc-900">
                <input
                  type="search"
                  aria-label="Search tasks"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search tasks..."
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                />
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by priority"
                  value={priorityFilter}
                  onChange={(e) => {
                    setPriorityFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="">All priorities</option>
                  {PRIORITY_OPTIONS.map((priority) => (
                    <option key={priority} value={priority}>
                      {priority}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Sort tasks"
                  value={`${sortBy}:${sortOrder}`}
                  onChange={(e) => {
                    const [field, dir] = e.target.value.split(':');
                    setSortBy(field);
                    setSortOrder(dir === 'asc' ? 'asc' : 'desc');
                    setPage(1);
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="createdAt:desc">Newest first</option>
                  <option value="priority:desc">Highest priority</option>
                  <option value="priority:asc">Lowest priority</option>
                  <option value="dueDate:asc">Earliest due date</option>
                </select>
                <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={overdueOnly}
                    onChange={(e) => {
                      setOverdueOnly(e.target.checked);
                      setPage(1);
                    }}
                    className="h-4 w-4 rounded border-zinc-300 text-indigo-600"
                  />
                  Overdue only
                </label>
              </div>

              {tasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    No matching tasks found.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {tasks.map((task) => (
                    <div
                      key={task._id}
                      className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                            {task.title}
                          </h2>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${PRIORITY_BADGE[task.priority]}`}
                          >
                            {task.priority}
                          </span>
                        </div>
                        {task.description && (
                          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                            {task.description}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-4 text-xs text-zinc-500 dark:text-zinc-400">
                          <span>
                            Assignee:{' '}
                            {task.assigneeId
                              ? (memberNameById.get(task.assigneeId) ?? 'Assigned')
                              : 'Unassigned'}
                          </span>
                          {task.dueDate && (
                            <span>Due: {new Date(task.dueDate).toLocaleDateString()}</span>
                          )}
                          <span>v{task.version}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <select
                          aria-label={`Status for ${task.title}`}
                          value={task.status}
                          onChange={(e) =>
                            void handleStatusChange(task, e.target.value as TaskStatus)
                          }
                          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          {STATUS_OPTIONS.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void openTaskComments(task)}
                          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          Comments
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between text-sm text-zinc-600 dark:text-zinc-400">
                  <span>
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} tasks)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-zinc-300 px-3 py-1 disabled:opacity-50 dark:border-zinc-700"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="rounded-lg border border-zinc-300 px-3 py-1 disabled:opacity-50 dark:border-zinc-700"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="space-y-3">
              {activities.length === 0 ? (
                <p className="text-sm text-zinc-500">No activity recorded yet.</p>
              ) : (
                activities.map((item) => (
                  <div
                    key={item._id}
                    className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <div>
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {item.action}
                      </span>{' '}
                      <span className="text-zinc-600 dark:text-zinc-400">
                        by {memberNameById.get(item.actorId) ?? 'Team member'}
                      </span>
                    </div>
                    <span className="text-xs text-zinc-500">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'members' && (
            <div className="space-y-6">
              {isOwner && (
                <form
                  onSubmit={handleInviteMember}
                  className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5 sm:flex-row sm:items-end dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex-1">
                    <label
                      htmlFor="invite-email"
                      className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Add Team Member by Email
                    </label>
                    <input
                      id="invite-email"
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@teamflow.dev"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={inviting}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {inviting ? 'Adding...' : 'Add Member'}
                  </button>
                </form>
              )}

              <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {members.map((member) => (
                  <div key={member.id} className="flex items-center justify-between px-5 py-4">
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {member.name}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">{member.email}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium capitalize text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {member.role}
                      </span>
                      {isOwner && member.role !== 'owner' && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveMember(member.id)}
                          className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {showNewTaskModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-task-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="new-task-heading"
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                New Task
              </h2>
              <button
                type="button"
                onClick={() => setShowNewTaskModal(false)}
                className="rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4">
              <div>
                <label
                  htmlFor="task-title"
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Title *
                </label>
                <input
                  id="task-title"
                  name="title"
                  type="text"
                  required
                  maxLength={150}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Implement API validation"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="task-description"
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Description
                </label>
                <textarea
                  id="task-description"
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Details, acceptance criteria, or links..."
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="task-status"
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Status
                  </label>
                  <select
                    id="task-status"
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    {STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="task-priority"
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Priority
                  </label>
                  <select
                    id="task-priority"
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    {PRIORITY_OPTIONS.map((priority) => (
                      <option key={priority} value={priority}>
                        {priority}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="task-due-date"
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Due Date
                  </label>
                  <input
                    id="task-due-date"
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>

                {isOwner && (
                  <div>
                    <label
                      htmlFor="task-assignee"
                      className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Assignee
                    </label>
                    <select
                      id="task-assignee"
                      value={newAssigneeId}
                      onChange={(e) => setNewAssigneeId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="">Unassigned</option>
                      {members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewTaskModal(false)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingTask}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {creatingTask ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="comments-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="comments-heading"
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Comments — {selectedTask.title}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                className="rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>

            <div className="mb-4 max-h-64 space-y-3 overflow-y-auto">
              {comments.length === 0 ? (
                <p className="text-sm text-zinc-500">No comments yet.</p>
              ) : (
                comments.map((comment) => (
                  <div
                    key={comment._id}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
                  >
                    <div className="mb-1 flex justify-between text-xs text-zinc-500">
                      <span>{memberNameById.get(comment.authorId) ?? 'Team member'}</span>
                      <span>{new Date(comment.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-sm text-zinc-800 dark:text-zinc-200">{comment.body}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddComment} className="space-y-3">
              <textarea
                aria-label="New comment"
                required
                rows={2}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder="Write a comment..."
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={postingComment}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {postingComment ? 'Posting...' : 'Post Comment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
