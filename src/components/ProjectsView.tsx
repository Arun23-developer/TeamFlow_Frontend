'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import {
  apiRequest,
  formatErrorMessage,
  getUserRefId,
  isUnauthorizedError,
  type ProjectItem,
  type PublicUser,
} from '@/lib/api';

/** Authenticated projects directory listing accessible workspaces and creation flow. */
export function ProjectsView() {
  return (
    <ProtectedRoute>
      {(user) => <ProjectsDirectory user={user} />}
    </ProtectedRoute>
  );
}

function ProjectsDirectory({ user }: { user: PublicUser }) {
  const router = useRouter();
  const routerRef = useRef(router);
  const nameId = useId();
  const descId = useId();

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const { projects: list } = await apiRequest<{ projects: ProjectItem[] }>('/api/projects');
      setProjects(list);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setLoadError(formatErrorMessage(err, 'Failed to load projects'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchInitialProjects() {
      try {
        const { projects: list } = await apiRequest<{ projects: ProjectItem[] }>('/api/projects');
        if (!active) return;
        setProjects(list);
        setLoadError(null);
      } catch (err) {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          routerRef.current.replace('/login');
          return;
        }
        setLoadError(formatErrorMessage(err, 'Failed to load projects'));
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchInitialProjects();
    return () => {
      active = false;
    };
  }, []);

  function handleToggleCreateForm() {
    setShowCreateForm((prev) => {
      if (prev) {
        setCreateError(null);
        setProjectName('');
        setProjectDescription('');
      }
      return !prev;
    });
  }

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreateError(null);
    setSuccessMessage(null);

    const trimmedName = projectName.trim();
    const trimmedDesc = projectDescription.trim();
    if (!trimmedName || trimmedName.length > 100) {
      setCreateError('Project name is required (max 100 characters).');
      return;
    }
    if (trimmedDesc.length > 1000) {
      setCreateError('Project description must be 1000 characters or fewer.');
      return;
    }

    setCreating(true);
    try {
      const { project } = await apiRequest<{ project: ProjectItem }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          description: trimmedDesc,
        }),
      });
      setProjects((prev) => [project, ...prev]);
      setProjectName('');
      setProjectDescription('');
      setShowCreateForm(false);
      setSuccessMessage(`Project "${project.name}" created.`);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        routerRef.current.replace('/login');
        return;
      }
      setCreateError(formatErrorMessage(err, 'Failed to create project'));
    } finally {
      setCreating(false);
    }
  }

  return (
    <AppShell user={user}>
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Projects
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Select a project workspace to manage tasks, members, and activity.
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggleCreateForm}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
        >
          {showCreateForm ? 'Cancel' : '+ New Project'}
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadProjects()}
            className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-950"
          >
            Retry
          </button>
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

      {showCreateForm && (
        <form
          onSubmit={handleCreateProject}
          className="mb-8 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        >
          <h2 className="mb-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Create Project
          </h2>
          {createError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {createError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={nameId}
                className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Project Name *
              </label>
              <input
                id={nameId}
                type="text"
                required
                maxLength={100}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="API Migration"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
            <div>
              <label
                htmlFor={descId}
                className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Description
              </label>
              <input
                id={descId}
                type="text"
                maxLength={1000}
                value={projectDescription}
                onChange={(e) => setProjectDescription(e.target.value)}
                placeholder="Scope and milestones"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
          Loading projects...
        </p>
      ) : loadError && projects.length === 0 ? null : projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No projects yet. Create one to start organizing tasks.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => {
            const isOwner = getUserRefId(project.ownerId) === user.id;
            return (
              <Link
                key={project._id}
                href={`/projects/${project._id}`}
                className="group flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-6 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-700"
              >
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="break-words text-lg font-semibold text-zinc-900 group-hover:text-indigo-600 dark:text-zinc-100 dark:group-hover:text-indigo-400">
                      {project.name}
                    </h2>
                    <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {isOwner ? 'Owner' : 'Member'}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 break-words text-sm text-zinc-600 dark:text-zinc-400">
                    {project.description || 'No description provided.'}
                  </p>
                </div>
                <div className="mt-6 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <span>{project.members.length} team member(s)</span>
                  <span className="font-medium text-indigo-600 dark:text-indigo-400">
                    Open →
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
