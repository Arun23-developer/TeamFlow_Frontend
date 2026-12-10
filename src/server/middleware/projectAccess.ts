import type { Types } from 'mongoose';
import { Project, type IProject, type ProjectRole } from '../models/Project';
import { HttpError, parseObjectId } from '../utils/http';

export interface ProjectAccessResult {
  project: IProject;
  role: ProjectRole;
}

/** Determine the user's role in a project, or null if not a member. */
export function getProjectRole(project: IProject, userId: Types.ObjectId): ProjectRole | null {
  if (project.ownerId.equals(userId)) {
    return 'owner';
  }
  const entry = project.members.find((member) => member.userId.equals(userId));
  return entry ? entry.role : null;
}

/** Check whether a given user ID belongs to a project as owner or member. */
export function isProjectMember(project: IProject, userId: Types.ObjectId): boolean {
  return getProjectRole(project, userId) !== null;
}

/**
 * Load a project by ID and enforce membership (and optional required role).
 * Throws 400 for malformed ID, 404 when missing, and 403 when unauthorized.
 */
export async function loadProjectWithAccess(
  rawProjectId: unknown,
  userId: Types.ObjectId,
  requiredRole?: ProjectRole
): Promise<ProjectAccessResult> {
  const projectId = parseObjectId(rawProjectId, 'projectId');
  const project = await Project.findById(projectId);
  if (!project) {
    throw new HttpError(404, 'Project not found');
  }

  const role = getProjectRole(project, userId);
  if (!role) {
    throw new HttpError(403, 'You do not have access to this project');
  }

  if (requiredRole && role !== requiredRole) {
    throw new HttpError(403, `Only project ${requiredRole}s can perform this action`);
  }

  return { project, role };
}
