import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectsView } from '@/components/ProjectsView';
import { ProjectWorkspaceContent } from '@/components/ProjectWorkspace';

const pushMock = vi.fn();
const replaceMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: refreshMock,
  }),
  useParams: () => ({
    projectId: 'proj-1',
  }),
  usePathname: () => '/projects/proj-1',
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

describe('Projects & Team Permissions Frontend UI', () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    refreshMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('displays accurate Owner vs Member badges when ownerId is populated', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects') {
        return Promise.resolve(
          mockJsonResponse(200, {
            projects: [
              {
                _id: 'proj-1',
                name: 'Owned Project',
                description: 'Created by Alice',
                ownerId: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
                members: [{ userId: 'user-owner', role: 'owner' }],
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
              {
                _id: 'proj-2',
                name: 'Joined Project',
                description: 'Created by Bob',
                ownerId: { _id: 'user-bob', name: 'Bob Owner', email: 'bob@teamflow.dev' },
                members: [
                  { userId: 'user-bob', role: 'owner' },
                  { userId: 'user-owner', role: 'member' },
                ],
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
          })
        );
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProjectsView />);

    await waitFor(() => {
      expect(screen.getByText('Owned Project')).toBeTruthy();
    });
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.getByText('Member')).toBeTruthy();
  });

  it('enforces Member UI restrictions on tasks, members, and project settings', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-member', name: 'Bob Member', email: 'bob@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects/proj-1') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'TeamFlow Core',
              description: 'Main workspace',
              ownerId: 'user-owner',
              members: [
                { userId: 'user-owner', role: 'owner' },
                { userId: 'user-member', role: 'member' },
              ],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/members') {
        return Promise.resolve(
          mockJsonResponse(200, {
            members: [
              { id: 'user-owner', role: 'owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
              { id: 'user-member', role: 'member', name: 'Bob Member', email: 'bob@teamflow.dev' },
            ],
          })
        );
      }
      if (url === '/api/projects/proj-1/activity') {
        return Promise.resolve(mockJsonResponse(200, { activities: [] }));
      }
      if (url === '/api/projects/proj-1/dashboard') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: { id: 'proj-1', name: 'TeamFlow Core', memberCount: 2 },
            stats: {
              totalTasks: 2,
              completedTasks: 0,
              overdueTasks: 0,
              unassignedTasks: 1,
              assignedToMeCount: 1,
              completionRate: 0,
              byStatus: { Backlog: 1, 'To Do': 1, 'In Progress': 0, Done: 0 },
              byPriority: { Low: 0, Medium: 1, High: 1, Critical: 0 },
              byAssignee: [],
            },
            assignedToMeTasks: [
              {
                _id: 'task-owner',
                title: 'Owner Task',
                status: 'Backlog',
                priority: 'High',
                dueDate: null,
              },
            ],
            recentActivity: [],
          })
        );
      }
      if (url.startsWith('/api/projects/proj-1/tasks')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            tasks: [
              {
                _id: 'task-owner',
                projectId: 'proj-1',
                title: 'Owner Task',
                description: '',
                status: 'Backlog',
                priority: 'High',
                dueDate: null,
                assigneeId: { _id: 'user-member', name: 'Bob Member', email: 'bob@teamflow.dev' },
                createdBy: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
                version: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
              {
                _id: 'task-member',
                projectId: 'proj-1',
                title: 'Member Own Task',
                description: '',
                status: 'To Do',
                priority: 'Medium',
                dueDate: null,
                assigneeId: null,
                createdBy: { _id: 'user-member', name: 'Bob Member', email: 'bob@teamflow.dev' },
                version: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            pagination: { total: 2, page: 1, limit: 20, totalPages: 1 },
          })
        );
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProjectWorkspaceContent />);

    await waitFor(() => {
      expect(screen.getByText('Owner Task')).toBeTruthy();
      expect(screen.getByText('Member Own Task')).toBeTruthy();
    });

    // Assignee name resolves from populated object
    expect(screen.getByText('Assignee: Bob Member')).toBeTruthy();
    // Only 1 Edit and 1 Delete button (for Member's own task, NOT Owner's task)
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);
    // Both tasks still allow status change
    expect(screen.getByLabelText('Status for Owner Task')).toBeTruthy();
    expect(screen.getByLabelText('Status for Member Own Task')).toBeTruthy();

    // Members tab: read-only for member
    fireEvent.click(screen.getByRole('tab', { name: 'members' }));
    expect(screen.getByText('Only the project owner can add or remove project members.')).toBeTruthy();
    expect(screen.queryByLabelText('Add Team Member by Email')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();

    // Settings tab: read-only for member
    fireEvent.click(screen.getByRole('tab', { name: 'settings' }));
    expect(screen.getByText('Only the project owner can manage project settings.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save Settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Project' })).toBeNull();
  });

  it('allows Owner to add/remove members and update project settings', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects/proj-1' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'TeamFlow Core',
              description: 'Main workspace',
              ownerId: 'user-owner',
              members: [
                { userId: 'user-owner', role: 'owner' },
                { userId: 'user-member', role: 'member' },
              ],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1' && init?.method === 'PATCH') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'Renamed Workspace',
              description: 'Updated description',
              ownerId: 'user-owner',
              members: [
                { userId: 'user-owner', role: 'owner' },
                { userId: 'user-member', role: 'member' },
              ],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/members') {
        return Promise.resolve(
          mockJsonResponse(200, {
            members: [
              { id: 'user-owner', role: 'owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
              { id: 'user-member', role: 'member', name: 'Bob Member', email: 'bob@teamflow.dev' },
            ],
          })
        );
      }
      if (url === '/api/projects/proj-1/activity') {
        return Promise.resolve(mockJsonResponse(200, { activities: [] }));
      }
      if (url === '/api/projects/proj-1/dashboard') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: { id: 'proj-1', name: 'TeamFlow Core', memberCount: 2 },
            stats: {
              totalTasks: 0,
              completedTasks: 0,
              overdueTasks: 0,
              unassignedTasks: 0,
              assignedToMeCount: 0,
              completionRate: 0,
              byStatus: { Backlog: 0, 'To Do': 0, 'In Progress': 0, Done: 0 },
              byPriority: { Low: 0, Medium: 0, High: 0, Critical: 0 },
              byAssignee: [],
            },
            assignedToMeTasks: [],
            recentActivity: [],
          })
        );
      }
      if (url.startsWith('/api/projects/proj-1/tasks')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            tasks: [],
            pagination: { total: 0, page: 1, limit: 20, totalPages: 1 },
          })
        );
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProjectWorkspaceContent />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'TeamFlow Core' })).toBeTruthy();
    });

    // Members tab: owner sees invite form and Remove button only for non-owner
    fireEvent.click(screen.getByRole('tab', { name: 'members' }));
    expect(screen.getByLabelText('Add Team Member by Email')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(1);

    // Settings tab: owner can update project name and description
    fireEvent.click(screen.getByRole('tab', { name: 'settings' }));
    fireEvent.change(screen.getByLabelText('Project Name'), {
      target: { value: 'Renamed Workspace' },
    });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Updated description' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Renamed Workspace' })).toBeTruthy();
    });
  });

  it('displays whole-project dashboard metrics, assigned tasks, and 10 recent activities independently of pagination', async () => {
    const recentActivity = Array.from({ length: 10 }, (_, idx) => ({
      _id: `act-${idx + 1}`,
      projectId: 'proj-1',
      actorId: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
      action: 'TASK_CREATED',
      taskTitleSnapshot: `Activity Task ${idx + 1}`,
      createdAt: '2026-01-01T00:00:00.000Z',
    }));

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-member', name: 'Bob Member', email: 'bob@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects/proj-1') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'Metrics Workspace',
              description: 'Dashboard test',
              ownerId: 'user-owner',
              members: [
                { userId: 'user-owner', role: 'owner' },
                { userId: 'user-member', role: 'member' },
              ],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/members') {
        return Promise.resolve(
          mockJsonResponse(200, {
            members: [
              { id: 'user-owner', role: 'owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
              { id: 'user-member', role: 'member', name: 'Bob Member', email: 'bob@teamflow.dev' },
            ],
          })
        );
      }
      if (url === '/api/projects/proj-1/activity') {
        return Promise.resolve(mockJsonResponse(200, { activities: recentActivity }));
      }
      if (url === '/api/projects/proj-1/dashboard') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: { id: 'proj-1', name: 'Metrics Workspace', memberCount: 2 },
            stats: {
              totalTasks: 12,
              completedTasks: 3,
              overdueTasks: 4,
              unassignedTasks: 2,
              assignedToMeCount: 5,
              completionRate: 25,
              byStatus: { Backlog: 2, 'To Do': 4, 'In Progress': 3, Done: 3 },
              byPriority: { Low: 2, Medium: 4, High: 4, Critical: 2 },
              byAssignee: [],
            },
            assignedToMeTasks: [
              {
                _id: 'task-my-1',
                title: 'My Assigned Urgent Task',
                status: 'In Progress',
                priority: 'Critical',
                dueDate: null,
              },
            ],
            recentActivity,
          })
        );
      }
      if (url.startsWith('/api/projects/proj-1/tasks')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            tasks: [
              {
                _id: 'task-page-1',
                projectId: 'proj-1',
                title: 'Only Paginated Row',
                description: '',
                status: 'To Do',
                priority: 'Low',
                dueDate: null,
                assigneeId: null,
                createdBy: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
                version: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            pagination: { total: 1, page: 1, limit: 20, totalPages: 3 },
          })
        );
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProjectWorkspaceContent />);

    // Whole-project overview strip shows 12 total, 4 overdue, 5 assigned, and status badges even when table shows 1 paginated row
    await waitFor(() => {
      expect(screen.getByText('12')).toBeTruthy();
      expect(screen.getByText('Only Paginated Row')).toBeTruthy();
    });
    expect(screen.getByText('Backlog: 2')).toBeTruthy();
    expect(screen.getByText('To Do: 4')).toBeTruthy();
    expect(screen.getByText('In Progress: 3')).toBeTruthy();
    expect(screen.getByText('Done: 3')).toBeTruthy();

    // Dashboard tab shows full breakdown, assigned-to-you list, and 10 recent activity entries
    fireEvent.click(screen.getByRole('tab', { name: 'dashboard' }));
    expect(screen.getByRole('heading', { name: 'Project Dashboard' })).toBeTruthy();
    expect(screen.getByText('Completion rate: 25%')).toBeTruthy();
    expect(screen.getByText('My Assigned Urgent Task')).toBeTruthy();
    expect(screen.getByText('Recent Activity (Latest 10)')).toBeTruthy();
    expect(screen.getByText(/Activity Task 1$/)).toBeTruthy();
    expect(screen.getByText(/Activity Task 10$/)).toBeTruthy();
  });

  it('requires confirmation before deleting a task and handles 409 edit conflict with reload prompt', async () => {
    let deleteCalled = false;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects/proj-1') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'Conflict Workspace',
              description: 'Testing conflicts and confirmations',
              ownerId: 'user-owner',
              members: [{ userId: 'user-owner', role: 'owner' }],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/members') {
        return Promise.resolve(
          mockJsonResponse(200, {
            members: [
              { id: 'user-owner', role: 'owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
            ],
          })
        );
      }
      if (url === '/api/projects/proj-1/activity') {
        return Promise.resolve(mockJsonResponse(200, { activities: [] }));
      }
      if (url === '/api/projects/proj-1/dashboard') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: { id: 'proj-1', name: 'Conflict Workspace', memberCount: 1 },
            stats: {
              totalTasks: 1,
              completedTasks: 0,
              overdueTasks: 0,
              unassignedTasks: 1,
              assignedToMeCount: 0,
              completionRate: 0,
              byStatus: { Backlog: 1, 'To Do': 0, 'In Progress': 0, Done: 0 },
              byPriority: { Low: 0, Medium: 1, High: 0, Critical: 0 },
              byAssignee: [],
            },
            assignedToMeTasks: [],
            recentActivity: [],
          })
        );
      }
      if (url === '/api/projects/proj-1/tasks/task-1' && init?.method === 'PATCH') {
        return Promise.resolve(
          mockJsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message: 'Task was updated by another user. Please reload the latest version.',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/tasks/task-1' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            task: {
              _id: 'task-1',
              projectId: 'proj-1',
              title: 'Latest Title From Other User',
              description: 'Fresh server description',
              status: 'In Progress',
              priority: 'High',
              dueDate: null,
              assigneeId: null,
              createdBy: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
              version: 1,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/tasks/task-1' && init?.method === 'DELETE') {
        deleteCalled = true;
        return Promise.resolve(mockJsonResponse(200, { message: 'Task deleted' }));
      }
      if (url.startsWith('/api/projects/proj-1/tasks')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            tasks: [
              {
                _id: 'task-1',
                projectId: 'proj-1',
                title: 'Shared Task',
                description: '',
                status: 'Backlog',
                priority: 'Medium',
                dueDate: null,
                assigneeId: null,
                createdBy: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
                version: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
          })
        );
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProjectWorkspaceContent />);

    await waitFor(() => {
      expect(screen.getByText('Shared Task')).toBeTruthy();
    });

    // Open Edit modal and submit stale edit -> 409 conflict banner & reload prompt
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Title *'), {
      target: { value: 'My Stale Edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(
        screen.getByText('Task was updated by another user. Please reload the latest version.')
      ).toBeTruthy();
    });

    // Reload latest task updates the form cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest task' }));
    await waitFor(() => {
      expect((screen.getByLabelText('Title *') as HTMLInputElement).value).toBe(
        'Latest Title From Other User'
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Delete requires explicit confirmation dialog before sending DELETE
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(deleteCalled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => {
      expect(deleteCalled).toBe(true);
      expect(screen.getByRole('status').textContent).toContain('Deleted');
    });
  });

  it('creates a new task via the New Task modal and displays it in the task list', async () => {
    const taskList: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects/proj-1') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'TeamFlow Web Platform',
              description: 'Workspace',
              ownerId: 'user-owner',
              members: [{ userId: 'user-owner', role: 'owner' }],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          })
        );
      }
      if (url === '/api/projects/proj-1/members') {
        return Promise.resolve(
          mockJsonResponse(200, {
            members: [
              { id: 'user-owner', role: 'owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
            ],
          })
        );
      }
      if (url === '/api/projects/proj-1/activity') {
        return Promise.resolve(mockJsonResponse(200, { activities: [] }));
      }
      if (url === '/api/projects/proj-1/dashboard') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: { id: 'proj-1', name: 'TeamFlow Web Platform', memberCount: 1 },
            stats: {
              totalTasks: taskList.length,
              completedTasks: 0,
              overdueTasks: 0,
              unassignedTasks: taskList.length,
              assignedToMeCount: 0,
              completionRate: 0,
              byStatus: { Backlog: 0, 'To Do': taskList.length, 'In Progress': 0, Done: 0 },
              byPriority: { Low: 0, Medium: 0, High: taskList.length, Critical: 0 },
              byAssignee: [],
            },
            assignedToMeTasks: [],
            recentActivity: [],
          })
        );
      }
      if (url === '/api/projects/proj-1/tasks' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        const createdTask = {
          _id: 'task-created-1',
          projectId: 'proj-1',
          title: String(body.title),
          description: String(body.description ?? ''),
          status: String(body.status ?? 'Backlog'),
          priority: String(body.priority ?? 'Medium'),
          dueDate: null,
          assigneeId: null,
          createdBy: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          version: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
        taskList.unshift(createdTask);
        return Promise.resolve(mockJsonResponse(201, { task: createdTask }));
      }
      if (url.startsWith('/api/projects/proj-1/tasks')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            tasks: taskList,
            pagination: { total: taskList.length, page: 1, limit: 20, totalPages: 1 },
          })
        );
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProjectWorkspaceContent />);

    await waitFor(() => {
      expect(screen.getByText('No matching tasks found.')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ New Task' }));
    fireEvent.change(screen.getByLabelText('Title *'), {
      target: { value: 'Implement Integration Tests' },
    });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Cover task creation in UI' },
    });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'To Do' } });
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'High' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Task' }));

    await waitFor(() => {
      expect(screen.getByText('Implement Integration Tests')).toBeTruthy();
      expect(screen.getByText('Task created.')).toBeTruthy();
    });
  });

  it('distinguishes ProjectsView load error from empty state and supports comment deletion & Enter-key conflict guard', async () => {
    const fetchErr = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects') {
        return Promise.resolve(mockJsonResponse(500, { error: { message: 'Database unavailable' } }));
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchErr);

    render(<ProjectsView />);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Database unavailable');
    });
    expect(screen.queryByText(/No projects yet/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();

    cleanup();
    vi.unstubAllGlobals();

    let patchCalls = 0;
    let commentDeleteCalls = 0;
    const fetchWorkspace = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return Promise.resolve(
          mockJsonResponse(200, {
            user: { id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
          })
        );
      }
      if (url === '/api/projects/proj-1') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: {
              _id: 'proj-1',
              name: 'Workspace',
              description: '',
              ownerId: 'user-owner',
              members: [{ userId: 'user-owner', role: 'owner' }],
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            members: [
              { id: 'user-owner', role: 'owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
            ],
          })
        );
      }
      if (url.startsWith('/api/projects/proj-1/activity')) {
        return Promise.resolve(mockJsonResponse(200, { activities: [] }));
      }
      if (url === '/api/projects/proj-1/dashboard') {
        return Promise.resolve(
          mockJsonResponse(200, {
            project: { id: 'proj-1', name: 'Workspace', memberCount: 1 },
            stats: {
              totalTasks: 1,
              completedTasks: 0,
              overdueTasks: 0,
              unassignedTasks: 1,
              assignedToMeCount: 0,
              completionRate: 0,
              byStatus: { Backlog: 1, 'To Do': 0, 'In Progress': 0, Done: 0 },
              byPriority: { Low: 0, Medium: 1, High: 0, Critical: 0 },
              byAssignee: [],
            },
            assignedToMeTasks: [],
            recentActivity: [],
          })
        );
      }
      if (url === '/api/projects/proj-1/tasks/task-1' && init?.method === 'PATCH') {
        patchCalls += 1;
        return Promise.resolve(
          mockJsonResponse(409, { error: { code: 'CONFLICT', message: 'Stale edit rejected' } })
        );
      }
      if (url.startsWith('/api/projects/proj-1/tasks')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            tasks: [
              {
                _id: 'task-1',
                projectId: 'proj-1',
                title: 'Commented Task',
                description: '',
                status: 'Backlog',
                priority: 'Medium',
                dueDate: '2026-12-10T23:59:59.999Z',
                assigneeId: null,
                createdBy: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
                version: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
          })
        );
      }
      if (url.startsWith('/api/tasks/task-1/comments?')) {
        return Promise.resolve(
          mockJsonResponse(200, {
            comments: [
              {
                _id: 'comment-1',
                taskId: 'task-1',
                projectId: 'proj-1',
                authorId: { _id: 'user-owner', name: 'Alice Owner', email: 'alice@teamflow.dev' },
                body: 'Removable note',
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            pagination: { total: 1, page: 1, limit: 50, totalPages: 1 },
          })
        );
      }
      if (url === '/api/tasks/task-1/comments/comment-1' && init?.method === 'DELETE') {
        commentDeleteCalls += 1;
        return Promise.resolve(mockJsonResponse(200, { message: 'Comment deleted' }));
      }
      return Promise.resolve(mockJsonResponse(404, {}));
    });
    vi.stubGlobal('fetch', fetchWorkspace);

    render(<ProjectWorkspaceContent />);

    await waitFor(() => {
      expect(screen.getByText('Commented Task')).toBeTruthy();
    });

    // Trigger 409 conflict, then verify pressing Enter / submitting the form does NOT resend stale PATCH
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(screen.getByText('Stale edit rejected')).toBeTruthy();
    });
    expect(patchCalls).toBe(1);

    const titleInput = screen.getByLabelText('Title *');
    fireEvent.submit(titleInput.closest('form') as HTMLFormElement);
    expect(patchCalls).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Open comments drawer and delete comment via confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: 'Comments' }));
    await waitFor(() => {
      expect(screen.getByText('Removable note')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Delete comment/i }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(commentDeleteCalls).toBe(1);
      expect(screen.queryByText('Removable note')).toBeNull();
    });
  });
});
