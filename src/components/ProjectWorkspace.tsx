'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import {
  apiRequest,
  formatErrorMessage,
  getUserRefId,
  getUserRefName,
  isConflictError,
  isUnauthorizedError,
  type ActivityItem,
  type CommentItem,
  type PaginationMeta,
  type ProjectDashboardResponse,
  type ProjectItem,
  type ProjectMemberProfile,
  type PublicUser,
  type TaskItem,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/api';

type ConfirmAction =
  | { kind: 'delete-task'; task: TaskItem }
  | { kind: 'remove-member'; member: ProjectMemberProfile }
  | { kind: 'delete-project'; projectName: string };

const STATUS_OPTIONS: TaskStatus[] = ['Backlog', 'To Do', 'In Progress', 'Done'];
const PRIORITY_OPTIONS: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  Low: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  Medium: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  High: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  Critical: 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300',
};

/** Inner client workspace relying on dynamic route params inside a Suspense boundary. */
export function ProjectWorkspaceContent() {
  return (
    <ProtectedRoute>
      {(user) => <ProjectWorkspaceInner user={user} />}
    </ProtectedRoute>
  );
}

function ProjectWorkspaceInner({ user }: { user: PublicUser }) {
  const router = useRouter();
  const routerRef = useRef(router);
  const params = useParams<{ projectId: string }>();
  const projectId = params.projectId;

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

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
  const [dashboard, setDashboard] = useState<ProjectDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [workspaceConflict, setWorkspaceConflict] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'tasks' | 'activity' | 'members' | 'settings'
  >('tasks');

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
  const [newTaskError, setNewTaskError] = useState<string | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);

  // Edit task modal state
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState<TaskStatus>('Backlog');
  const [editPriority, setEditPriority] = useState<TaskPriority>('Medium');
  const [editDueDate, setEditDueDate] = useState('');
  const [editAssigneeId, setEditAssigneeId] = useState('');
  const [editTaskError, setEditTaskError] = useState<string | null>(null);
  const [editConflictMessage, setEditConflictMessage] = useState<string | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [reloadingTask, setReloadingTask] = useState(false);

  // Task comments drawer state
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);

  // Pending per-item action guards & confirmation state
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmPending, setConfirmPending] = useState(false);

  // Member invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);

  // Project settings state (owner only)
  const [settingsName, setSettingsName] = useState('');
  const [settingsDescription, setSettingsDescription] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);

  const isOwner = Boolean(project && getUserRefId(project.ownerId) === user.id);

  const handleWorkspaceError = useCallback((err: unknown, fallbackMessage: string) => {
    if (isUnauthorizedError(err)) {
      routerRef.current.replace('/login');
      return;
    }
    setError(formatErrorMessage(err, fallbackMessage));
  }, []);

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

  const fetchDashboard = useCallback(async () => {
    const data = await apiRequest<ProjectDashboardResponse>(
      `/api/projects/${projectId}/dashboard`
    );
    setDashboard(data);
  }, [projectId]);

  useEffect(() => {
    let active = true;

    async function loadProject() {
      try {
        const [
          { project: loadedProject },
          { members: loadedMembers },
          { activities: loadedActivities },
          loadedDashboard,
        ] = await Promise.all([
          apiRequest<{ project: ProjectItem }>(`/api/projects/${projectId}`),
          apiRequest<{ members: ProjectMemberProfile[] }>(`/api/projects/${projectId}/members`),
          apiRequest<{ activities: ActivityItem[] }>(`/api/projects/${projectId}/activity`),
          apiRequest<ProjectDashboardResponse>(`/api/projects/${projectId}/dashboard`),
        ]);
        if (!active) return;
        setProject(loadedProject);
        setSettingsName(loadedProject.name);
        setSettingsDescription(loadedProject.description ?? '');
        setMembers(loadedMembers);
        setActivities(loadedActivities);
        setDashboard(loadedDashboard);
      } catch (err) {
        if (!active) return;
        handleWorkspaceError(err, 'Unable to load project workspace');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProject();
    return () => {
      active = false;
    };
  }, [projectId, handleWorkspaceError]);

  const hasProject = Boolean(project);

  useEffect(() => {
    if (!hasProject) return;
    let active = true;

    async function loadTasks() {
      setLoadingTasks(true);
      try {
        const data = await apiRequest<{ tasks: TaskItem[]; pagination: PaginationMeta }>(
          `/api/projects/${projectId}/tasks?${buildTaskQuery()}`
        );
        if (!active) return;
        setTasks(data.tasks);
        setPagination(data.pagination);
      } catch (err) {
        if (!active) return;
        handleWorkspaceError(err, 'Failed to refresh tasks');
      } finally {
        if (active) setLoadingTasks(false);
      }
    }

    void loadTasks();
    return () => {
      active = false;
    };
  }, [hasProject, projectId, buildTaskQuery, handleWorkspaceError]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (confirmAction && !confirmPending) {
        setConfirmAction(null);
      } else if (editingTask && !savingTask && !reloadingTask) {
        setEditingTask(null);
      } else if (showNewTaskModal && !creatingTask) {
        setShowNewTaskModal(false);
      } else if (selectedTask && !postingComment) {
        setSelectedTask(null);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    confirmAction,
    confirmPending,
    editingTask,
    savingTask,
    reloadingTask,
    showNewTaskModal,
    creatingTask,
    selectedTask,
    postingComment,
  ]);

  function clearNotifications() {
    setError(null);
    setSuccessMessage(null);
    setWorkspaceConflict(null);
  }

  async function handleReloadLatestTasks() {
    clearNotifications();
    setLoadingTasks(true);
    try {
      await Promise.all([fetchTasks(), fetchActivity(), fetchDashboard()]);
      setSuccessMessage('Reloaded the latest tasks.');
    } catch (err) {
      handleWorkspaceError(err, 'Failed to reload tasks');
    } finally {
      setLoadingTasks(false);
    }
  }

  async function handleCreateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creatingTask) return;
    clearNotifications();
    setNewTaskError(null);

    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle || trimmedTitle.length > 150) {
      setNewTaskError('Task title is required (max 150 characters).');
      return;
    }
    if (newDescription.length > 5000) {
      setNewTaskError('Description must be 5000 characters or fewer.');
      return;
    }

    setCreatingTask(true);

    try {
      const payload: Record<string, unknown> = {
        title: trimmedTitle,
        description: newDescription.trim(),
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
      setSuccessMessage('Task created.');

      await Promise.all([fetchTasks(), fetchActivity(), fetchDashboard()]);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setNewTaskError(formatErrorMessage(err, 'Failed to create task'));
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleStatusChange(task: TaskItem, nextStatus: TaskStatus) {
    if (pendingTaskIds.includes(task._id)) return;
    clearNotifications();
    setPendingTaskIds((prev) => [...prev, task._id]);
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
      setSuccessMessage(`Updated "${updated.title}" to ${updated.status}.`);
      await Promise.all([fetchActivity(), fetchDashboard()]);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      if (isConflictError(err)) {
        setWorkspaceConflict(err.message);
        return;
      }
      handleWorkspaceError(err, 'Failed to update task');
    } finally {
      setPendingTaskIds((prev) => prev.filter((id) => id !== task._id));
    }
  }

  async function openTaskComments(task: TaskItem) {
    setSelectedTask(task);
    setComments([]);
    setCommentError(null);
    setLoadingComments(true);
    clearNotifications();
    try {
      const data = await apiRequest<{ comments: CommentItem[] }>(`/api/tasks/${task._id}/comments`);
      setComments(data.comments);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setCommentError(formatErrorMessage(err, 'Failed to load comments'));
    } finally {
      setLoadingComments(false);
    }
  }

  async function handleAddComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTask || postingComment) return;
    setCommentError(null);
    const trimmedBody = commentBody.trim();
    if (!trimmedBody || trimmedBody.length > 2000) {
      setCommentError('Comment text is required (max 2000 characters).');
      return;
    }

    setPostingComment(true);
    try {
      const { comment } = await apiRequest<{ comment: CommentItem }>(
        `/api/tasks/${selectedTask._id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ body: trimmedBody }),
        }
      );
      setComments((prev) => [...prev, comment]);
      setCommentBody('');
      setSuccessMessage('Comment posted.');
      await fetchActivity();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setCommentError(formatErrorMessage(err, 'Failed to post comment'));
    } finally {
      setPostingComment(false);
    }
  }

  async function handleInviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inviting) return;
    clearNotifications();

    const normalizedEmail = inviteEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setError('Valid member email is required.');
      return;
    }

    setInviting(true);
    try {
      await apiRequest(`/api/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: normalizedEmail }),
      });
      setInviteEmail('');
      setSuccessMessage(`Added ${normalizedEmail} to the project.`);
      await Promise.all([fetchMembers(), fetchActivity(), fetchDashboard()]);
    } catch (err) {
      handleWorkspaceError(err, 'Failed to add member');
    } finally {
      setInviting(false);
    }
  }

  async function handleRemoveMember(member: ProjectMemberProfile) {
    if (removingMemberId) return;
    clearNotifications();
    setRemovingMemberId(member.id);
    try {
      await apiRequest(`/api/projects/${projectId}/members/${member.id}`, {
        method: 'DELETE',
      });
      setSuccessMessage(`Removed ${member.name} and cleared their task assignments.`);
      await Promise.all([fetchMembers(), fetchTasks(), fetchActivity(), fetchDashboard()]);
    } catch (err) {
      handleWorkspaceError(err, 'Failed to remove member');
    } finally {
      setRemovingMemberId(null);
    }
  }

  function applyTaskToEditForm(task: TaskItem) {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDescription(task.description ?? '');
    setEditStatus(task.status);
    setEditPriority(task.priority);
    setEditDueDate(task.dueDate ? task.dueDate.slice(0, 10) : '');
    setEditAssigneeId(getUserRefId(task.assigneeId) ?? '');
  }

  function openEditTask(task: TaskItem) {
    applyTaskToEditForm(task);
    setEditTaskError(null);
    setEditConflictMessage(null);
    clearNotifications();
  }

  async function handleReloadEditingTask() {
    if (!editingTask || reloadingTask) return;
    setReloadingTask(true);
    setEditTaskError(null);
    try {
      const { task: latest } = await apiRequest<{ task: TaskItem }>(
        `/api/projects/${projectId}/tasks/${editingTask._id}`
      );
      applyTaskToEditForm(latest);
      setEditConflictMessage(null);
      setTasks((prev) => prev.map((item) => (item._id === latest._id ? latest : item)));
      if (selectedTask?._id === latest._id) {
        setSelectedTask(latest);
      }
      setSuccessMessage('Loaded latest task version.');
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setEditTaskError(formatErrorMessage(err, 'Failed to reload latest task'));
    } finally {
      setReloadingTask(false);
    }
  }

  async function handleUpdateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingTask || savingTask) return;
    setEditTaskError(null);
    setEditConflictMessage(null);

    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle || trimmedTitle.length > 150) {
      setEditTaskError('Task title is required (max 150 characters).');
      return;
    }
    if (editDescription.length > 5000) {
      setEditTaskError('Description must be 5000 characters or fewer.');
      return;
    }

    setSavingTask(true);

    try {
      const payload: Record<string, unknown> = {
        version: editingTask.version,
        title: trimmedTitle,
        description: editDescription.trim(),
        status: editStatus,
        priority: editPriority,
        dueDate: editDueDate ? new Date(editDueDate).toISOString() : null,
      };
      if (isOwner) {
        payload.assigneeId = editAssigneeId || null;
      }

      const { task: updated } = await apiRequest<{ task: TaskItem }>(
        `/api/projects/${projectId}/tasks/${editingTask._id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );

      setTasks((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
      if (selectedTask?._id === updated._id) {
        setSelectedTask(updated);
      }
      setEditingTask(null);
      setSuccessMessage(`Saved changes to "${updated.title}".`);
      await Promise.all([fetchActivity(), fetchDashboard()]);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      if (isConflictError(err)) {
        setEditConflictMessage(err.message);
        return;
      }
      setEditTaskError(formatErrorMessage(err, 'Failed to update task'));
    } finally {
      setSavingTask(false);
    }
  }

  async function handleDeleteTask(task: TaskItem) {
    if (pendingTaskIds.includes(task._id)) return;
    clearNotifications();
    setPendingTaskIds((prev) => [...prev, task._id]);
    try {
      await apiRequest(`/api/projects/${projectId}/tasks/${task._id}`, {
        method: 'DELETE',
      });
      if (selectedTask?._id === task._id) {
        setSelectedTask(null);
      }
      setSuccessMessage(`Deleted "${task.title}".`);
      await Promise.all([fetchTasks(), fetchActivity(), fetchDashboard()]);
    } catch (err) {
      handleWorkspaceError(err, 'Failed to delete task');
    } finally {
      setPendingTaskIds((prev) => prev.filter((id) => id !== task._id));
    }
  }

  async function handleUpdateProjectSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingSettings) return;
    clearNotifications();

    const trimmedName = settingsName.trim();
    const trimmedDescription = settingsDescription.trim();
    if (!trimmedName || trimmedName.length > 100) {
      setError('Project name is required (max 100 characters).');
      return;
    }
    if (trimmedDescription.length > 1000) {
      setError('Project description must be 1000 characters or fewer.');
      return;
    }

    setSavingSettings(true);
    try {
      const { project: updated } = await apiRequest<{ project: ProjectItem }>(
        `/api/projects/${projectId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: trimmedName,
            description: trimmedDescription,
          }),
        }
      );
      setProject(updated);
      setSettingsName(updated.name);
      setSettingsDescription(updated.description ?? '');
      setSuccessMessage('Project settings updated.');
    } catch (err) {
      handleWorkspaceError(err, 'Failed to update project settings');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDeleteProject() {
    if (deletingProject) return;
    setDeletingProject(true);
    clearNotifications();
    try {
      await apiRequest(`/api/projects/${projectId}`, { method: 'DELETE' });
      router.push('/projects');
      router.refresh();
    } catch (err) {
      handleWorkspaceError(err, 'Failed to delete project');
      setDeletingProject(false);
    }
  }

  async function handleExecuteConfirmedAction() {
    if (!confirmAction || confirmPending) return;
    setConfirmPending(true);
    try {
      if (confirmAction.kind === 'delete-task') {
        await handleDeleteTask(confirmAction.task);
      } else if (confirmAction.kind === 'remove-member') {
        await handleRemoveMember(confirmAction.member);
      } else if (confirmAction.kind === 'delete-project') {
        await handleDeleteProject();
      }
      setConfirmAction(null);
    } finally {
      setConfirmPending(false);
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
              onClick={() => {
                setNewTaskError(null);
                setShowNewTaskModal(true);
              }}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
            >
              + New Task
            </button>
          </div>

          {workspaceConflict && (
            <div
              role="alert"
              className="mb-6 flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <span>{workspaceConflict}</span>
              <button
                type="button"
                onClick={() => void handleReloadLatestTasks()}
                disabled={loadingTasks}
                className="w-fit rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {loadingTasks ? 'Reloading...' : 'Reload latest tasks'}
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              aria-live="polite"
              className="mb-6 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <span>{successMessage}</span>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="ml-4 text-xs font-medium underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {dashboard && (
            <section
              aria-label="Project overview metrics"
              className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Tasks</p>
                <p className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
                  {dashboard.stats.totalTasks}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Overdue Tasks
                </p>
                <p className="mt-1 text-2xl font-semibold text-red-600 dark:text-red-400">
                  {dashboard.stats.overdueTasks}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Assigned to You
                </p>
                <p className="mt-1 text-2xl font-semibold text-indigo-600 dark:text-indigo-400">
                  {dashboard.stats.assignedToMeCount}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">By Status</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  {STATUS_OPTIONS.map((status) => (
                    <span
                      key={status}
                      className="rounded-md bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    >
                      {status}: {dashboard.stats.byStatus[status] ?? 0}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          )}

          <nav
            aria-label="Project workspace sections"
            className="mb-6 flex gap-2 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800"
          >
            {(['dashboard', 'tasks', 'activity', 'members', 'settings'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                aria-pressed={activeTab === tab}
                onClick={() => setActiveTab(tab)}
                className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium capitalize transition-colors ${
                  activeTab === tab
                    ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                    : 'border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </nav>

          {activeTab === 'dashboard' && dashboard && (
            <section aria-label="Project dashboard" className="space-y-6">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                    Project Dashboard
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Whole-project metrics calculated across all tasks, independent of task table
                    filters and pagination.
                  </p>
                </div>
                <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Completion rate: {dashboard.stats.completionRate}%
                </span>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <h3 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Tasks by Status
                  </h3>
                  <div className="space-y-3">
                    {STATUS_OPTIONS.map((status) => {
                      const count = dashboard.stats.byStatus[status] ?? 0;
                      const pct =
                        dashboard.stats.totalTasks > 0
                          ? Math.round((count / dashboard.stats.totalTasks) * 100)
                          : 0;
                      return (
                        <div key={status}>
                          <div className="mb-1 flex items-center justify-between text-sm">
                            <span className="text-zinc-700 dark:text-zinc-300">{status}</span>
                            <span className="font-medium text-zinc-900 dark:text-zinc-100">
                              {count}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                            <div
                              className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Assigned to You
                    </h3>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      {dashboard.stats.assignedToMeCount} total
                    </span>
                  </div>
                  {!dashboard.assignedToMeTasks || dashboard.assignedToMeTasks.length === 0 ? (
                    <p className="text-sm text-zinc-500 dark:text-zinc-400">
                      No tasks currently assigned to you.
                    </p>
                  ) : (
                    <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {dashboard.assignedToMeTasks.map((task) => (
                        <li
                          key={task._id}
                          className="flex items-center justify-between gap-3 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                              {task.title}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              {task.status} · {task.priority}
                              {task.dueDate
                                ? ` · Due ${new Date(task.dueDate).toLocaleDateString()}`
                                : ''}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <h3 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Recent Activity (Latest 10)
                </h3>
                {dashboard.recentActivity.length === 0 ? (
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    No activity recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {dashboard.recentActivity.slice(0, 10).map((item) => (
                      <ActivityEntryRow
                        key={item._id}
                        item={item}
                        memberNameById={memberNameById}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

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

              {loadingTasks ? (
                <p role="status" className="text-sm text-zinc-500">
                  Loading tasks...
                </p>
              ) : tasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    No matching tasks found.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {tasks.map((task) => {
                    const canModifyTask = isOwner || getUserRefId(task.createdBy) === user.id;
                    const taskPending = pendingTaskIds.includes(task._id);
                    return (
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
                                ? getUserRefName(task.assigneeId, memberNameById, 'Assigned')
                                : 'Unassigned'}
                            </span>
                            <span>
                              Created by:{' '}
                              {getUserRefName(task.createdBy, memberNameById, 'Team member')}
                            </span>
                            {task.dueDate && (
                              <span>Due: {new Date(task.dueDate).toLocaleDateString()}</span>
                            )}
                            <span>v{task.version}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Status for ${task.title}`}
                            disabled={taskPending}
                            value={task.status}
                            onChange={(e) =>
                              void handleStatusChange(task, e.target.value as TaskStatus)
                            }
                            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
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
                          {canModifyTask && (
                            <>
                              <button
                                type="button"
                                disabled={taskPending}
                                onClick={() => openEditTask(task)}
                                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={taskPending}
                                onClick={() => setConfirmAction({ kind: 'delete-task', task })}
                                className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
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
                  <ActivityEntryRow key={item._id} item={item} memberNameById={memberNameById} />
                ))
              )}
            </div>
          )}

          {activeTab === 'members' && (
            <div className="space-y-6">
              {isOwner ? (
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
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                  Only the project owner can add or remove project members.
                </p>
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
                          disabled={removingMemberId === member.id}
                          onClick={() => setConfirmAction({ kind: 'remove-member', member })}
                          className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          {removingMemberId === member.id ? 'Removing...' : 'Remove'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-6">
              {isOwner ? (
                <>
                  <form
                    onSubmit={handleUpdateProjectSettings}
                    className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      Project Settings
                    </h2>
                    <div>
                      <label
                        htmlFor="settings-name"
                        className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Project Name
                      </label>
                      <input
                        id="settings-name"
                        type="text"
                        required
                        maxLength={100}
                        value={settingsName}
                        onChange={(e) => setSettingsName(e.target.value)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="settings-description"
                        className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Description
                      </label>
                      <textarea
                        id="settings-description"
                        rows={3}
                        maxLength={1000}
                        value={settingsDescription}
                        onChange={(e) => setSettingsDescription(e.target.value)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {savingSettings ? 'Saving...' : 'Save Settings'}
                      </button>
                    </div>
                  </form>

                  <div className="flex flex-col gap-4 rounded-xl border border-red-200 bg-red-50/50 p-6 sm:flex-row sm:items-center sm:justify-between dark:border-red-900/60 dark:bg-red-950/20">
                    <div>
                      <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
                        Delete Project
                      </h3>
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        Permanently remove this project, its tasks, comments, and activity history.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={deletingProject}
                      onClick={() =>
                        setConfirmAction({ kind: 'delete-project', projectName: project.name })
                      }
                      className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {deletingProject ? 'Deleting...' : 'Delete Project'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
                  <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Project Settings
                  </h2>
                  <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                    Only the project owner can manage project settings.
                  </p>
                  <dl className="mt-4 divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
                    <div className="py-3">
                      <dt className="font-medium text-zinc-500 dark:text-zinc-400">Name</dt>
                      <dd className="mt-1 text-zinc-900 dark:text-zinc-100">{project.name}</dd>
                    </div>
                    <div className="py-3">
                      <dt className="font-medium text-zinc-500 dark:text-zinc-400">Description</dt>
                      <dd className="mt-1 text-zinc-900 dark:text-zinc-100">
                        {project.description || 'No description provided.'}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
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
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="new-task-heading"
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                New Task
              </h2>
              <button
                type="button"
                disabled={creatingTask}
                onClick={() => setShowNewTaskModal(false)}
                className="rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>

            {newTaskError && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {newTaskError}
              </div>
            )}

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

      {editingTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-task-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="edit-task-heading"
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Edit Task
              </h2>
              <button
                type="button"
                disabled={savingTask || reloadingTask}
                onClick={() => setEditingTask(null)}
                className="rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>

            {editConflictMessage && (
              <div
                role="alert"
                className="mb-4 flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
              >
                <p>{editConflictMessage}</p>
                <button
                  type="button"
                  disabled={reloadingTask}
                  onClick={() => void handleReloadEditingTask()}
                  className="w-fit rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {reloadingTask ? 'Reloading...' : 'Reload latest task'}
                </button>
              </div>
            )}

            {editTaskError && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {editTaskError}
              </div>
            )}

            <form onSubmit={handleUpdateTask} className="space-y-4">
              <div>
                <label
                  htmlFor="edit-task-title"
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Title *
                </label>
                <input
                  id="edit-task-title"
                  type="text"
                  required
                  maxLength={150}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-task-description"
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Description
                </label>
                <textarea
                  id="edit-task-description"
                  rows={3}
                  maxLength={5000}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-task-status"
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Status
                  </label>
                  <select
                    id="edit-task-status"
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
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
                    htmlFor="edit-task-priority"
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Priority
                  </label>
                  <select
                    id="edit-task-priority"
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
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
                    htmlFor="edit-task-due-date"
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Due Date
                  </label>
                  <input
                    id="edit-task-due-date"
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>

                {isOwner && (
                  <div>
                    <label
                      htmlFor="edit-task-assignee"
                      className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Assignee
                    </label>
                    <select
                      id="edit-task-assignee"
                      value={editAssigneeId}
                      onChange={(e) => setEditAssigneeId(e.target.value)}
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
                  disabled={savingTask || reloadingTask}
                  onClick={() => setEditingTask(null)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTask || reloadingTask || Boolean(editConflictMessage)}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {savingTask ? 'Saving...' : 'Save Changes'}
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
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="comments-heading"
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Comments — {selectedTask.title}
              </h2>
              <button
                type="button"
                disabled={postingComment}
                onClick={() => setSelectedTask(null)}
                className="rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>

            {commentError && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {commentError}
              </div>
            )}

            <div className="mb-4 max-h-64 space-y-3 overflow-y-auto">
              {loadingComments ? (
                <p role="status" className="text-sm text-zinc-500">
                  Loading comments...
                </p>
              ) : comments.length === 0 ? (
                <p className="text-sm text-zinc-500">No comments yet.</p>
              ) : (
                comments.map((comment) => (
                  <div
                    key={comment._id}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
                  >
                    <div className="mb-1 flex justify-between text-xs text-zinc-500">
                      <span>{getUserRefName(comment.authorId, memberNameById, 'Former member')}</span>
                      <span>{new Date(comment.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-sm text-zinc-800 dark:text-zinc-200">{comment.body}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddComment} className="space-y-3">
              <div>
                <label htmlFor="new-comment" className="sr-only">
                  New comment
                </label>
                <textarea
                  id="new-comment"
                  aria-label="New comment"
                  required
                  maxLength={2000}
                  rows={2}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Write a comment..."
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>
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

      {confirmAction && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-action-heading"
          aria-describedby="confirm-action-description"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <h2
              id="confirm-action-heading"
              className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
            >
              {confirmAction.kind === 'delete-task'
                ? 'Delete Task'
                : confirmAction.kind === 'remove-member'
                  ? 'Remove Team Member'
                  : 'Delete Project'}
            </h2>
            <p
              id="confirm-action-description"
              className="mt-2 text-sm text-zinc-600 dark:text-zinc-400"
            >
              {confirmAction.kind === 'delete-task'
                ? `Are you sure you want to delete "${confirmAction.task.title}"? This permanently removes the task and its comments.`
                : confirmAction.kind === 'remove-member'
                  ? `Remove ${confirmAction.member.name} (${confirmAction.member.email}) from this project? They will lose project access and their assigned tasks will become unassigned.`
                  : `Are you sure you want to delete "${confirmAction.projectName}"? This permanently deletes the project, all tasks, comments, and activity history.`}
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={confirmPending}
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmPending}
                onClick={() => void handleExecuteConfirmedAction()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {confirmPending
                  ? 'Processing...'
                  : confirmAction.kind === 'remove-member'
                    ? 'Confirm Remove'
                    : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function ActivityEntryRow({
  item,
  memberNameById,
}: {
  item: ActivityItem;
  memberNameById: Map<string, string>;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <span className="font-medium text-zinc-900 dark:text-zinc-100">{item.action}</span>
        {item.taskTitleSnapshot && (
          <span className="text-zinc-700 dark:text-zinc-300"> · {item.taskTitleSnapshot}</span>
        )}{' '}
        <span className="text-zinc-600 dark:text-zinc-400">
          by {getUserRefName(item.actorId, memberNameById, 'Former member')}
        </span>
      </div>
      <span className="text-xs text-zinc-500">{new Date(item.createdAt).toLocaleString()}</span>
    </div>
  );
}

/** Interactive project workspace wrapped in Suspense for Next.js production builds. */
export function ProjectWorkspace() {
  return (
    <Suspense
      fallback={<p className="py-12 text-center text-sm text-slate-500">Loading workspace...</p>}
    >
      <ProjectWorkspaceContent />
    </Suspense>
  );
}
