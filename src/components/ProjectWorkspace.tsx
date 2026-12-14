'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { AppShell } from '@/components/AppShell';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import {
  formatActivityDetail,
  formatDueDateUTC,
  isTaskOverdue,
  serializeDueDateInput,
} from '@/components/workspaceHelpers';
import {
  ApiError,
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
  | { kind: 'delete-comment'; taskId: string; comment: CommentItem }
  | { kind: 'remove-member'; member: ProjectMemberProfile }
  | { kind: 'delete-project'; projectName: string };

type WorkspaceTab = 'dashboard' | 'tasks' | 'activity' | 'members' | 'settings';

const WORKSPACE_TABS: readonly WorkspaceTab[] = [
  'dashboard',
  'tasks',
  'activity',
  'members',
  'settings',
];
const STATUS_OPTIONS: TaskStatus[] = ['Backlog', 'To Do', 'In Progress', 'Done'];
const PRIORITY_OPTIONS: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];
const ACTIVITY_ACTION_OPTIONS = [
  'TASK_CREATED',
  'TASK_DELETED',
  'STATUS_CHANGED',
  'ASSIGNEE_CHANGED',
  'MEMBER_ADDED',
  'MEMBER_REMOVED',
] as const;

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  Low: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  Medium: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  High: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  Critical: 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300',
};

const CONTROL_INPUT_CLASS =
  'rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';

const MODAL_INPUT_CLASS =
  'w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';

const MODAL_SELECT_CLASS =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  return Array.from(nodes);
}

/** Trap focus within an open modal dialog and restore focus when closed. */
function useModalAccessibility(
  isOpen: boolean,
  canClose: boolean,
  onClose: () => void,
  dialogRef: RefObject<HTMLDivElement | null>
) {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const frame = window.requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, dialogRef]);

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (event.defaultPrevented || document.activeElement?.tagName === 'SELECT') {
          return;
        }
        if (canClose) {
          onClose();
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, canClose, onClose, dialogRef]);
}

/** Inner client workspace relying on dynamic route params inside a Suspense boundary. */
export function ProjectWorkspaceContent() {
  const params = useParams<{ projectId: string }>();
  return (
    <ProtectedRoute>
      {(user) => <ProjectWorkspaceInner key={params.projectId} projectId={params.projectId} user={user} />}
    </ProtectedRoute>
  );
}

function ProjectWorkspaceInner({ projectId, user }: { projectId: string; user: PublicUser }) {
  const router = useRouter();
  const routerRef = useRef(router);
  const uid = useId();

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
  const [activityPagination, setActivityPagination] = useState<PaginationMeta>({
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 1,
  });
  const [activityActionFilter, setActivityActionFilter] = useState('');
  const [loadingMoreActivity, setLoadingMoreActivity] = useState(false);

  const [dashboard, setDashboard] = useState<ProjectDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [workspaceConflict, setWorkspaceConflict] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tasks');

  // Task query controls
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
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
  const [editReloadNotice, setEditReloadNotice] = useState<string | null>(null);
  const [editTaskDeleted, setEditTaskDeleted] = useState(false);
  const [savingTask, setSavingTask] = useState(false);
  const [reloadingTask, setReloadingTask] = useState(false);

  // Task comments drawer state
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsPagination, setCommentsPagination] = useState<PaginationMeta>({
    total: 0,
    page: 1,
    limit: 50,
    totalPages: 1,
  });
  const [loadingComments, setLoadingComments] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const commentFetchSeqRef = useRef(0);

  // Task & member pending action state
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [settingsName, setSettingsName] = useState('');
  const [settingsDescription, setSettingsDescription] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmPending, setConfirmPending] = useState(false);

  const newTaskDialogRef = useRef<HTMLDivElement | null>(null);
  const editTaskDialogRef = useRef<HTMLDivElement | null>(null);
  const commentsDialogRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);

  const isOwner = project ? getUserRefId(project.ownerId) === user.id : false;

  const handleWorkspaceError = useCallback((err: unknown, fallback: string) => {
    if (isUnauthorizedError(err)) {
      routerRef.current.replace('/login');
      return;
    }
    setError(formatErrorMessage(err, fallback));
  }, []);

  // Debounce search input cleanly to avoid firing a GET /tasks request on every keystroke.
  useEffect(() => {
    if (searchInput === search) return;
    const handle = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [searchInput, search]);

  const buildTaskQuery = useCallback(() => {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    if (statusFilter) query.set('status', statusFilter);
    if (priorityFilter) query.set('priority', priorityFilter);
    if (assigneeFilter) query.set('assignee', assigneeFilter);
    if (overdueOnly) query.set('overdue', 'true');
    query.set('sortBy', sortBy);
    query.set('sortOrder', sortOrder);
    query.set('page', String(page));
    query.set('limit', '20');
    return query.toString();
  }, [search, statusFilter, priorityFilter, assigneeFilter, overdueOnly, sortBy, sortOrder, page]);

  const fetchTasks = useCallback(async () => {
    const data = await apiRequest<{ tasks: TaskItem[]; pagination: PaginationMeta }>(
      `/api/projects/${projectId}/tasks?${buildTaskQuery()}`
    );
    setTasks(data.tasks);
    setPagination(data.pagination);
    if (data.pagination.totalPages > 0 && page > data.pagination.totalPages) {
      setPage(data.pagination.totalPages);
    } else if (data.pagination.total === 0 && page > 1) {
      setPage(1);
    }
  }, [projectId, buildTaskQuery, page]);

  const fetchActivity = useCallback(
    async (actionOverride?: string, targetPage = 1, append = false) => {
      const actionVal = actionOverride !== undefined ? actionOverride : activityActionFilter;
      const query = new URLSearchParams({ page: String(targetPage), limit: '25' });
      if (actionVal) query.set('action', actionVal);
      const data = await apiRequest<{ activities: ActivityItem[]; pagination?: PaginationMeta }>(
        `/api/projects/${projectId}/activity?${query.toString()}`
      );
      setActivities((prev) => (append ? [...prev, ...data.activities] : data.activities));
      if (data.pagination) {
        setActivityPagination(data.pagination);
      }
    },
    [projectId, activityActionFilter]
  );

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

  const syncAfterMutation = useCallback(
    async (targets: Array<Promise<unknown>>) => {
      try {
        await Promise.all(targets);
      } catch (err) {
        handleWorkspaceError(err, 'Action saved, but refreshing workspace views failed');
      }
    },
    [handleWorkspaceError]
  );

  const fetchWorkspaceSnapshot = useCallback(async () => {
    const [projectPayload, activityPayload, loadedDashboard] = await Promise.all([
      apiRequest<{ project: ProjectItem; members?: ProjectMemberProfile[] }>(
        `/api/projects/${projectId}`
      ),
      apiRequest<{ activities: ActivityItem[]; pagination?: PaginationMeta }>(
        `/api/projects/${projectId}/activity`
      ),
      apiRequest<ProjectDashboardResponse>(`/api/projects/${projectId}/dashboard`),
    ]);
    const loadedMembers = Array.isArray(projectPayload.members)
      ? projectPayload.members
      : (
          await apiRequest<{ members: ProjectMemberProfile[] }>(
            `/api/projects/${projectId}/members`
          )
        ).members;
    return {
      loadedProject: projectPayload.project,
      loadedMembers,
      activityPayload,
      loadedDashboard,
    };
  }, [projectId]);

  const applyWorkspaceSnapshot = useCallback(
    (snapshot: Awaited<ReturnType<typeof fetchWorkspaceSnapshot>>) => {
      setProject(snapshot.loadedProject);
      setSettingsName(snapshot.loadedProject.name);
      setSettingsDescription(snapshot.loadedProject.description ?? '');
      setMembers(snapshot.loadedMembers);
      setActivities(snapshot.activityPayload.activities);
      if (snapshot.activityPayload.pagination) {
        setActivityPagination(snapshot.activityPayload.pagination);
      }
      setDashboard(snapshot.loadedDashboard);
      setError(null);
    },
    []
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snapshot = await fetchWorkspaceSnapshot();
      applyWorkspaceSnapshot(snapshot);
    } catch (err) {
      handleWorkspaceError(err, 'Unable to load project workspace');
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspaceSnapshot, applyWorkspaceSnapshot, handleWorkspaceError]);

  useEffect(() => {
    let active = true;

    async function fetchInitialWorkspace() {
      try {
        const snapshot = await fetchWorkspaceSnapshot();
        if (!active) return;
        applyWorkspaceSnapshot(snapshot);
      } catch (err) {
        if (!active) return;
        handleWorkspaceError(err, 'Unable to load project workspace');
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchInitialWorkspace();
    return () => {
      active = false;
    };
  }, [fetchWorkspaceSnapshot, applyWorkspaceSnapshot, handleWorkspaceError]);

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
        if (data.pagination.totalPages > 0 && page > data.pagination.totalPages) {
          setPage(data.pagination.totalPages);
        } else if (data.pagination.total === 0 && page > 1) {
          setPage(1);
        }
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
  }, [hasProject, projectId, buildTaskQuery, page, handleWorkspaceError]);

  const closeNewTaskModal = useCallback(() => {
    setShowNewTaskModal(false);
    setNewTitle('');
    setNewDescription('');
    setNewStatus('Backlog');
    setNewPriority('Medium');
    setNewDueDate('');
    setNewAssigneeId('');
    setNewTaskError(null);
  }, []);

  const closeEditModal = useCallback(() => {
    setEditingTask(null);
    setEditTaskError(null);
    setEditConflictMessage(null);
    setEditReloadNotice(null);
    setEditTaskDeleted(false);
  }, []);

  const closeCommentsDrawer = useCallback(() => {
    setSelectedTask(null);
    setCommentBody('');
    setCommentError(null);
  }, []);

  const closeConfirmDialog = useCallback(() => {
    setConfirmAction(null);
  }, []);

  useModalAccessibility(
    showNewTaskModal && !editingTask && !selectedTask && !confirmAction,
    !creatingTask,
    closeNewTaskModal,
    newTaskDialogRef
  );
  useModalAccessibility(
    Boolean(editingTask) && !confirmAction,
    !savingTask && !reloadingTask,
    closeEditModal,
    editTaskDialogRef
  );
  useModalAccessibility(
    Boolean(selectedTask) && !confirmAction,
    !postingComment && !deletingCommentId,
    closeCommentsDrawer,
    commentsDialogRef
  );
  useModalAccessibility(
    Boolean(confirmAction),
    !confirmPending,
    closeConfirmDialog,
    confirmDialogRef
  );

  function clearNotifications() {
    setError(null);
    setSuccessMessage(null);
    setWorkspaceConflict(null);
  }

  function handleSelectTab(nextTab: WorkspaceTab) {
    clearNotifications();
    setActiveTab(nextTab);
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, currentIdx: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (currentIdx + delta + WORKSPACE_TABS.length) % WORKSPACE_TABS.length;
    handleSelectTab(WORKSPACE_TABS[nextIdx]);
  }

  function handleClearTaskFilters() {
    setSearchInput('');
    setSearch('');
    setStatusFilter('');
    setPriorityFilter('');
    setAssigneeFilter('');
    setOverdueOnly(false);
    setPage(1);
  }

  async function handleReloadLatestTasks() {
    clearNotifications();
    setLoadingTasks(true);
    try {
      const data = await apiRequest<{ tasks: TaskItem[]; pagination: PaginationMeta }>(
        `/api/projects/${projectId}/tasks?${buildTaskQuery()}`
      );
      setTasks(data.tasks);
      setPagination(data.pagination);
      if (selectedTask) {
        const refreshed = data.tasks.find((item) => item._id === selectedTask._id);
        if (refreshed) {
          setSelectedTask(refreshed);
        }
      }
      await Promise.all([fetchActivity(undefined, 1, false), fetchDashboard()]);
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
    if (newDescription.trim().length > 5000) {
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
      const serializedDue = serializeDueDateInput(newDueDate);
      if (serializedDue) payload.dueDate = serializedDue;
      if (isOwner && newAssigneeId) payload.assigneeId = newAssigneeId;

      await apiRequest<{ task: TaskItem }>(`/api/projects/${projectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      closeNewTaskModal();
      setPage(1);
      setSuccessMessage('Task created.');
      await syncAfterMutation([fetchTasks(), fetchActivity(undefined, 1, false), fetchDashboard()]);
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
      await syncAfterMutation([fetchActivity(undefined, 1, false), fetchDashboard()]);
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
    const seq = ++commentFetchSeqRef.current;
    setSelectedTask(task);
    setComments([]);
    setCommentBody('');
    setCommentsPagination({ total: 0, page: 1, limit: 50, totalPages: 1 });
    setCommentError(null);
    setLoadingComments(true);
    clearNotifications();
    try {
      const data = await apiRequest<{ comments: CommentItem[]; pagination?: PaginationMeta }>(
        `/api/tasks/${task._id}/comments?page=1&limit=50`
      );
      if (commentFetchSeqRef.current !== seq) return;
      setComments(data.comments);
      if (data.pagination) {
        setCommentsPagination(data.pagination);
      }
    } catch (err) {
      if (commentFetchSeqRef.current !== seq) return;
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setCommentError(formatErrorMessage(err, 'Failed to load comments'));
    } finally {
      if (commentFetchSeqRef.current === seq) {
        setLoadingComments(false);
      }
    }
  }

  async function handleLoadMoreComments() {
    if (!selectedTask || loadingMoreComments || commentsPagination.page >= commentsPagination.totalPages) {
      return;
    }
    const seq = commentFetchSeqRef.current;
    const nextPage = commentsPagination.page + 1;
    setLoadingMoreComments(true);
    setCommentError(null);
    try {
      const data = await apiRequest<{ comments: CommentItem[]; pagination?: PaginationMeta }>(
        `/api/tasks/${selectedTask._id}/comments?page=${nextPage}&limit=50`
      );
      if (commentFetchSeqRef.current !== seq) return;
      setComments((prev) => [...prev, ...data.comments]);
      if (data.pagination) {
        setCommentsPagination(data.pagination);
      }
    } catch (err) {
      if (commentFetchSeqRef.current !== seq) return;
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setCommentError(formatErrorMessage(err, 'Failed to load more comments'));
    } finally {
      if (commentFetchSeqRef.current === seq) {
        setLoadingMoreComments(false);
      }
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
      await syncAfterMutation([fetchActivity(undefined, 1, false)]);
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

  async function handleDeleteComment(taskId: string, comment: CommentItem) {
    if (deletingCommentId) return;
    setDeletingCommentId(comment._id);
    setCommentError(null);
    try {
      await apiRequest(`/api/tasks/${taskId}/comments/${comment._id}`, {
        method: 'DELETE',
      });
      setComments((prev) => prev.filter((item) => item._id !== comment._id));
      setSuccessMessage('Comment deleted.');
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setCommentError(formatErrorMessage(err, 'Failed to delete comment'));
    } finally {
      setDeletingCommentId(null);
    }
  }

  async function handleInviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inviting) return;
    clearNotifications();

    const normalizedEmail = inviteEmail.trim().toLowerCase();
    if (!normalizedEmail || normalizedEmail.length > 254) {
      setError('Valid member email is required (max 254 characters).');
      return;
    }

    setInviting(true);
    try {
      const res = await apiRequest<{ project?: ProjectItem; members?: ProjectMemberProfile[] }>(
        `/api/projects/${projectId}/members`,
        {
          method: 'POST',
          body: JSON.stringify({ email: normalizedEmail }),
        }
      );
      if (res.project) setProject(res.project);
      if (res.members) setMembers(res.members);
      setInviteEmail('');
      setSuccessMessage(`Added ${normalizedEmail} to the project.`);
      await syncAfterMutation([
        ...(res.members ? [] : [fetchMembers()]),
        fetchActivity(undefined, 1, false),
        fetchDashboard(),
      ]);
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
      setProject((prev) =>
        prev
          ? { ...prev, members: prev.members.filter((m) => getUserRefId(m.userId) !== member.id) }
          : prev
      );
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      if (assigneeFilter === member.id) {
        setAssigneeFilter('');
        setPage(1);
      }
      setSuccessMessage(`Removed ${member.name} and cleared their task assignments.`);
      await syncAfterMutation([
        fetchMembers(),
        fetchTasks(),
        fetchActivity(undefined, 1, false),
        fetchDashboard(),
      ]);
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
    setEditReloadNotice(null);
    setEditTaskDeleted(false);
    clearNotifications();
  }

  async function handleReloadEditingTask() {
    if (!editingTask || reloadingTask) return;
    setReloadingTask(true);
    setEditTaskError(null);
    setEditReloadNotice(null);
    try {
      const { task: latest } = await apiRequest<{ task: TaskItem }>(
        `/api/projects/${projectId}/tasks/${editingTask._id}`
      );
      applyTaskToEditForm(latest);
      setEditConflictMessage(null);
      setEditTaskDeleted(false);
      setEditReloadNotice('Loaded latest task version.');
      setTasks((prev) => prev.map((item) => (item._id === latest._id ? latest : item)));
      if (selectedTask?._id === latest._id) {
        setSelectedTask(latest);
      }
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        setEditConflictMessage(null);
        setEditTaskDeleted(true);
        setEditTaskError('This task was deleted by another user.');
        setTasks((prev) => prev.filter((item) => item._id !== editingTask._id));
        return;
      }
      setEditTaskError(formatErrorMessage(err, 'Failed to reload latest task'));
    } finally {
      setReloadingTask(false);
    }
  }

  async function handleUpdateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingTask || savingTask || reloadingTask || editConflictMessage || editTaskDeleted) return;
    setEditTaskError(null);
    setEditReloadNotice(null);

    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle || trimmedTitle.length > 150) {
      setEditTaskError('Task title is required (max 150 characters).');
      return;
    }
    if (editDescription.trim().length > 5000) {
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
        dueDate: serializeDueDateInput(editDueDate, editingTask.dueDate),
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
      closeEditModal();
      setSuccessMessage(`Saved changes to "${updated.title}".`);
      await syncAfterMutation([fetchActivity(undefined, 1, false), fetchDashboard()]);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      if (isConflictError(err)) {
        setEditConflictMessage(err.message);
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        setEditTaskDeleted(true);
        setEditTaskError('This task no longer exists. Close the dialog and refresh tasks.');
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
        closeCommentsDrawer();
      }
      setSuccessMessage(`Deleted "${task.title}".`);
      await syncAfterMutation([fetchTasks(), fetchActivity(undefined, 1, false), fetchDashboard()]);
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
      await syncAfterMutation([fetchDashboard()]);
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
      } else if (confirmAction.kind === 'delete-comment') {
        await handleDeleteComment(confirmAction.taskId, confirmAction.comment);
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

  async function handleActivityFilterChange(nextAction: string) {
    setActivityActionFilter(nextAction);
    try {
      await fetchActivity(nextAction, 1, false);
    } catch (err) {
      handleWorkspaceError(err, 'Failed to filter activity log');
    }
  }

  async function handleLoadMoreActivity() {
    if (loadingMoreActivity || activityPagination.page >= activityPagination.totalPages) return;
    setLoadingMoreActivity(true);
    try {
      await fetchActivity(undefined, activityPagination.page + 1, true);
    } catch (err) {
      handleWorkspaceError(err, 'Failed to load more activity');
    } finally {
      setLoadingMoreActivity(false);
    }
  }

  const memberNameById = new Map(members.map((m) => [m.id, m.name]));
  const hasActiveFilters = Boolean(
    searchInput.trim() || statusFilter || priorityFilter || assigneeFilter || overdueOnly
  );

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
        <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
          Loading workspace...
        </p>
      ) : !project ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          <span>{error ?? 'Project not found.'}</span>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-950"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="break-words text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {project.name}
                </h1>
                <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {isOwner ? 'Owner' : 'Member'}
                </span>
              </div>
              {project.description && (
                <p className="mt-1 break-words text-sm text-zinc-600 dark:text-zinc-400">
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
              className="shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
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

          <div
            role="tablist"
            aria-label="Project workspace sections"
            className="mb-6 flex gap-2 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800"
          >
            {WORKSPACE_TABS.map((tab, idx) => {
              const selected = activeTab === tab;
              return (
                <button
                  key={tab}
                  id={`${uid}-tab-${tab}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${uid}-tabpanel-${tab}`}
                  onClick={() => handleSelectTab(tab)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium capitalize transition-colors ${
                    selected
                      ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                      : 'border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>

          {activeTab === 'dashboard' && dashboard && (
            <section
              id={`${uid}-tabpanel-dashboard`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-dashboard`}
              className="space-y-6"
            >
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

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    Completed Tasks
                  </p>
                  <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
                    {dashboard.stats.completedTasks}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    Unassigned Tasks
                  </p>
                  <p className="mt-1 text-xl font-semibold text-zinc-900 dark:text-zinc-50">
                    {dashboard.stats.unassignedTasks}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    Team Members
                  </p>
                  <p className="mt-1 text-xl font-semibold text-zinc-900 dark:text-zinc-50">
                    {dashboard.project.memberCount}
                  </p>
                </div>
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
                      {dashboard.assignedToMeTasks.map((task) => {
                        const overdue = isTaskOverdue(task);
                        return (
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
                                {task.dueDate ? ` · Due ${formatDueDateUTC(task.dueDate)}` : ''}
                                {overdue ? ' · Overdue' : ''}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <h3 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Tasks by Priority
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    {PRIORITY_OPTIONS.map((priority) => (
                      <div
                        key={priority}
                        className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800"
                      >
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${PRIORITY_BADGE[priority]}`}
                        >
                          {priority}
                        </span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {dashboard.stats.byPriority[priority] ?? 0}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                  <h3 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Workload by Assignee
                  </h3>
                  {dashboard.stats.byAssignee.length === 0 ? (
                    <p className="text-sm text-zinc-500 dark:text-zinc-400">
                      No workload data recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                            <th className="py-2 pr-3 font-medium">Assignee</th>
                            <th className="px-2 py-2 text-right font-medium">Total</th>
                            <th className="px-2 py-2 text-right font-medium">Done</th>
                            <th className="pl-2 py-2 text-right font-medium">Overdue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                          {dashboard.stats.byAssignee.map((row) => (
                            <tr key={row.userId ?? 'unassigned'}>
                              <td className="py-2 pr-3 font-medium text-zinc-900 dark:text-zinc-100">
                                {row.name}
                              </td>
                              <td className="px-2 py-2 text-right text-zinc-700 dark:text-zinc-300">
                                {row.total}
                              </td>
                              <td className="px-2 py-2 text-right text-emerald-600 dark:text-emerald-400">
                                {row.completed}
                              </td>
                              <td className="pl-2 py-2 text-right text-red-600 dark:text-red-400">
                                {row.overdue}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
            <div
              id={`${uid}-tabpanel-tasks`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-tasks`}
              className="space-y-6"
            >
              <div className="grid gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6 dark:border-zinc-800 dark:bg-zinc-900">
                <input
                  type="search"
                  aria-label="Search tasks"
                  maxLength={200}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search tasks..."
                  className={CONTROL_INPUT_CLASS}
                />
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className={CONTROL_INPUT_CLASS}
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
                  className={CONTROL_INPUT_CLASS}
                >
                  <option value="">All priorities</option>
                  {PRIORITY_OPTIONS.map((priority) => (
                    <option key={priority} value={priority}>
                      {priority}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by assignee"
                  value={assigneeFilter}
                  onChange={(e) => {
                    setAssigneeFilter(e.target.value);
                    setPage(1);
                  }}
                  className={CONTROL_INPUT_CLASS}
                >
                  <option value="">All assignees</option>
                  <option value="unassigned">Unassigned</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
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
                  className={CONTROL_INPUT_CLASS}
                >
                  <option value="createdAt:desc">Newest first</option>
                  <option value="priority:desc">Highest priority</option>
                  <option value="priority:asc">Lowest priority</option>
                  <option value="dueDate:asc">Earliest due date</option>
                  <option value="dueDate:desc">Latest due date</option>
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
                <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
                  Loading tasks...
                </p>
              ) : tasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    No matching tasks found.
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleClearTaskFilters}
                      className="mt-3 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {tasks.map((task) => {
                    const canModifyTask = isOwner || getUserRefId(task.createdBy) === user.id;
                    const taskPending = pendingTaskIds.includes(task._id);
                    const overdue = isTaskOverdue(task);
                    return (
                      <div
                        key={task._id}
                        className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="break-words text-base font-semibold text-zinc-900 dark:text-zinc-100">
                              {task.title}
                            </h2>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${PRIORITY_BADGE[task.priority]}`}
                            >
                              {task.priority}
                            </span>
                            {overdue && (
                              <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950/70 dark:text-red-300">
                                Overdue
                              </span>
                            )}
                          </div>
                          {task.description && (
                            <p className="mt-1 break-words text-sm text-zinc-600 dark:text-zinc-400">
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
                            {task.dueDate && <span>Due: {formatDueDateUTC(task.dueDate)}</span>}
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
                            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-900 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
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
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                  <span>
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} tasks)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={loadingTasks || page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-zinc-300 px-3 py-1 disabled:opacity-50 dark:border-zinc-700"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={loadingTasks || page >= pagination.totalPages}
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
            <div
              id={`${uid}-tabpanel-activity`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-activity`}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Activity Log
                </h2>
                <select
                  aria-label="Filter activity by action"
                  value={activityActionFilter}
                  onChange={(e) => void handleActivityFilterChange(e.target.value)}
                  className={CONTROL_INPUT_CLASS}
                >
                  <option value="">All actions</option>
                  {ACTIVITY_ACTION_OPTIONS.map((action) => (
                    <option key={action} value={action}>
                      {action}
                    </option>
                  ))}
                </select>
              </div>

              {activities.length === 0 ? (
                <p className="text-sm text-zinc-500 dark:text-zinc-400">No activity recorded yet.</p>
              ) : (
                <div className="space-y-3">
                  {activities.map((item) => (
                    <ActivityEntryRow
                      key={item._id}
                      item={item}
                      memberNameById={memberNameById}
                    />
                  ))}
                </div>
              )}

              {activityPagination.page < activityPagination.totalPages && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMoreActivity}
                    onClick={() => void handleLoadMoreActivity()}
                    className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    {loadingMoreActivity ? 'Loading...' : 'Load more activity'}
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'members' && (
            <div
              id={`${uid}-tabpanel-members`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-members`}
              className="space-y-6"
            >
              {isOwner ? (
                <form
                  onSubmit={handleInviteMember}
                  className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5 sm:flex-row sm:items-end dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex-1">
                    <label
                      htmlFor={`${uid}-invite-email`}
                      className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Add Team Member by Email
                    </label>
                    <input
                      id={`${uid}-invite-email`}
                      type="email"
                      required
                      maxLength={254}
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@teamflow.dev"
                      className={MODAL_INPUT_CLASS}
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
                  <div
                    key={member.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {member.name}
                      </p>
                      <p className="break-all text-xs text-zinc-500 dark:text-zinc-400">
                        {member.email}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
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
            <div
              id={`${uid}-tabpanel-settings`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-settings`}
              className="space-y-6"
            >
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
                        htmlFor={`${uid}-settings-name`}
                        className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Project Name
                      </label>
                      <input
                        id={`${uid}-settings-name`}
                        type="text"
                        required
                        maxLength={100}
                        value={settingsName}
                        onChange={(e) => setSettingsName(e.target.value)}
                        className={MODAL_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${uid}-settings-description`}
                        className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Description
                      </label>
                      <textarea
                        id={`${uid}-settings-description`}
                        rows={3}
                        maxLength={1000}
                        value={settingsDescription}
                        onChange={(e) => setSettingsDescription(e.target.value)}
                        className={MODAL_INPUT_CLASS}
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
                      <dd className="mt-1 break-words text-zinc-900 dark:text-zinc-100">
                        {project.name}
                      </dd>
                    </div>
                    <div className="py-3">
                      <dt className="font-medium text-zinc-500 dark:text-zinc-400">Description</dt>
                      <dd className="mt-1 break-words text-zinc-900 dark:text-zinc-100">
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
          ref={newTaskDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${uid}-new-task-heading`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id={`${uid}-new-task-heading`}
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                New Task
              </h2>
              <button
                type="button"
                disabled={creatingTask}
                onClick={closeNewTaskModal}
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
                  htmlFor={`${uid}-task-title`}
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Title *
                </label>
                <input
                  id={`${uid}-task-title`}
                  name="title"
                  type="text"
                  required
                  maxLength={150}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Implement API validation"
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor={`${uid}-task-description`}
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Description
                </label>
                <textarea
                  id={`${uid}-task-description`}
                  rows={3}
                  maxLength={5000}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Details, acceptance criteria, or links..."
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${uid}-task-status`}
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Status
                  </label>
                  <select
                    id={`${uid}-task-status`}
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
                    className={MODAL_SELECT_CLASS}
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
                    htmlFor={`${uid}-task-priority`}
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Priority
                  </label>
                  <select
                    id={`${uid}-task-priority`}
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    className={MODAL_SELECT_CLASS}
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
                    htmlFor={`${uid}-task-due-date`}
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Due Date
                  </label>
                  <input
                    id={`${uid}-task-due-date`}
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className={MODAL_SELECT_CLASS}
                  />
                </div>

                {isOwner && (
                  <div>
                    <label
                      htmlFor={`${uid}-task-assignee`}
                      className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Assignee
                    </label>
                    <select
                      id={`${uid}-task-assignee`}
                      value={newAssigneeId}
                      onChange={(e) => setNewAssigneeId(e.target.value)}
                      className={MODAL_SELECT_CLASS}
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
                  disabled={creatingTask}
                  onClick={closeNewTaskModal}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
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
          ref={editTaskDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${uid}-edit-task-heading`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id={`${uid}-edit-task-heading`}
                className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Edit Task
              </h2>
              <button
                type="button"
                disabled={savingTask || reloadingTask}
                onClick={closeEditModal}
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

            {editReloadNotice && (
              <div
                role="status"
                aria-live="polite"
                className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {editReloadNotice}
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
                  htmlFor={`${uid}-edit-task-title`}
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Title *
                </label>
                <input
                  id={`${uid}-edit-task-title`}
                  type="text"
                  required
                  maxLength={150}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor={`${uid}-edit-task-description`}
                  className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Description
                </label>
                <textarea
                  id={`${uid}-edit-task-description`}
                  rows={3}
                  maxLength={5000}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${uid}-edit-task-status`}
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Status
                  </label>
                  <select
                    id={`${uid}-edit-task-status`}
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
                    className={MODAL_SELECT_CLASS}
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
                    htmlFor={`${uid}-edit-task-priority`}
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Priority
                  </label>
                  <select
                    id={`${uid}-edit-task-priority`}
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                    className={MODAL_SELECT_CLASS}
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
                    htmlFor={`${uid}-edit-task-due-date`}
                    className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Due Date
                  </label>
                  <input
                    id={`${uid}-edit-task-due-date`}
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className={MODAL_SELECT_CLASS}
                  />
                </div>

                {isOwner && (
                  <div>
                    <label
                      htmlFor={`${uid}-edit-task-assignee`}
                      className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Assignee
                    </label>
                    <select
                      id={`${uid}-edit-task-assignee`}
                      value={editAssigneeId}
                      onChange={(e) => setEditAssigneeId(e.target.value)}
                      className={MODAL_SELECT_CLASS}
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
                  onClick={closeEditModal}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTask || reloadingTask || Boolean(editConflictMessage) || editTaskDeleted}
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
          ref={commentsDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${uid}-comments-heading`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2
                id={`${uid}-comments-heading`}
                className="min-w-0 break-words text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Comments — {selectedTask.title}
              </h2>
              <button
                type="button"
                disabled={postingComment || Boolean(deletingCommentId)}
                onClick={closeCommentsDrawer}
                className="shrink-0 rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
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
                <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
                  Loading comments...
                </p>
              ) : comments.length === 0 ? (
                <p className="text-sm text-zinc-500 dark:text-zinc-400">No comments yet.</p>
              ) : (
                comments.map((comment) => {
                  const canDeleteComment =
                    isOwner || getUserRefId(comment.authorId) === user.id;
                  return (
                    <div
                      key={comment._id}
                      className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span>
                          {getUserRefName(comment.authorId, memberNameById, 'Former member')}
                        </span>
                        <div className="flex items-center gap-2">
                          <span>{new Date(comment.createdAt).toLocaleString()}</span>
                          {canDeleteComment && (
                            <button
                              type="button"
                              aria-label={`Delete comment by ${getUserRefName(comment.authorId, memberNameById, 'Former member')}`}
                              disabled={deletingCommentId === comment._id}
                              onClick={() =>
                                setConfirmAction({
                                  kind: 'delete-comment',
                                  taskId: selectedTask._id,
                                  comment,
                                })
                              }
                              className="font-medium text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                            >
                              {deletingCommentId === comment._id ? 'Deleting...' : 'Delete'}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="break-words text-sm text-zinc-800 dark:text-zinc-200">
                        {comment.body}
                      </p>
                    </div>
                  );
                })
              )}
              {commentsPagination.page < commentsPagination.totalPages && (
                <button
                  type="button"
                  disabled={loadingMoreComments}
                  onClick={() => void handleLoadMoreComments()}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {loadingMoreComments ? 'Loading...' : 'Load older comments'}
                </button>
              )}
            </div>

            <form onSubmit={handleAddComment} className="space-y-3">
              <div>
                <label htmlFor={`${uid}-new-comment`} className="sr-only">
                  New comment
                </label>
                <textarea
                  id={`${uid}-new-comment`}
                  aria-label="New comment"
                  required
                  maxLength={2000}
                  rows={2}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Write a comment..."
                  className={MODAL_INPUT_CLASS}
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
          ref={confirmDialogRef}
          tabIndex={-1}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`${uid}-confirm-heading`}
          aria-describedby={`${uid}-confirm-description`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <h2
              id={`${uid}-confirm-heading`}
              className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
            >
              {confirmAction.kind === 'delete-task'
                ? 'Delete Task'
                : confirmAction.kind === 'delete-comment'
                  ? 'Delete Comment'
                  : confirmAction.kind === 'remove-member'
                    ? 'Remove Team Member'
                    : 'Delete Project'}
            </h2>
            <p
              id={`${uid}-confirm-description`}
              className="mt-2 break-words text-sm text-zinc-600 dark:text-zinc-400"
            >
              {confirmAction.kind === 'delete-task'
                ? `Are you sure you want to delete "${confirmAction.task.title}"? This permanently removes the task and its comments.`
                : confirmAction.kind === 'delete-comment'
                  ? 'Are you sure you want to permanently delete this comment?'
                  : confirmAction.kind === 'remove-member'
                    ? `Remove ${confirmAction.member.name} (${confirmAction.member.email}) from this project? They will lose project access and their assigned tasks will become unassigned.`
                    : `Are you sure you want to delete "${confirmAction.projectName}"? This permanently deletes the project, all tasks, comments, and activity history.`}
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={confirmPending}
                onClick={closeConfirmDialog}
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
  const details = formatActivityDetail(item, memberNameById);
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
      <div className="min-w-0 break-words">
        <span className="font-medium text-zinc-900 dark:text-zinc-100">{item.action}</span>
        {item.taskTitleSnapshot && (
          <span className="text-zinc-700 dark:text-zinc-300"> · {item.taskTitleSnapshot}</span>
        )}{' '}
        <span className="text-zinc-600 dark:text-zinc-400">
          by {getUserRefName(item.actorId, memberNameById, 'Former member')}
        </span>
        {details && (
          <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">({details})</span>
        )}
      </div>
      <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
        {new Date(item.createdAt).toLocaleString()}
      </span>
    </div>
  );
}
