import { Router } from 'express';
import type { Types } from 'mongoose';
import { ActivityLog } from '../models/ActivityLog';
import { Project, type IProject, type ProjectRole } from '../models/Project';
import {
  PRIORITY_RANK,
  TASK_PRIORITIES,
  TASK_STATUSES,
  Task,
  type ITask,
  type TaskPriority,
  type TaskStatus,
} from '../models/Task';
import { User } from '../models/User';
import { getAuthUser, requireAuth } from '../middleware/auth';
import { isProjectMember, loadProjectWithAccess } from '../middleware/projectAccess';
import { runInTransaction } from '../utils/db';
import { HttpError, asyncHandler, escapeRegex, parseObjectId } from '../utils/http';

export const projectsRouter = Router();

projectsRouter.use(requireAuth);

const TASK_SORT_FIELDS: Record<string, string> = {
  priority: 'priorityRank',
  dueDate: 'dueDate',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  title: 'title',
  status: 'status',
};

function validateTitle(rawTitle: unknown): string {
  if (typeof rawTitle !== 'string') {
    throw new HttpError(400, 'Task title is required');
  }
  const trimmed = rawTitle.trim();
  if (trimmed.length === 0 || trimmed.length > 150) {
    throw new HttpError(400, 'Task title must be between 1 and 150 characters');
  }
  return trimmed;
}

function validateStatus(rawStatus: unknown): TaskStatus {
  if (typeof rawStatus !== 'string' || !(TASK_STATUSES as readonly string[]).includes(rawStatus)) {
    throw new HttpError(400, `Invalid status. Allowed values: ${TASK_STATUSES.join(', ')}`);
  }
  return rawStatus as TaskStatus;
}

function validatePriority(rawPriority: unknown): TaskPriority {
  if (
    typeof rawPriority !== 'string' ||
    !(TASK_PRIORITIES as readonly string[]).includes(rawPriority)
  ) {
    throw new HttpError(400, `Invalid priority. Allowed values: ${TASK_PRIORITIES.join(', ')}`);
  }
  return rawPriority as TaskPriority;
}

function validateDueDate(rawDueDate: unknown): Date | null {
  if (rawDueDate === null) return null;
  if (typeof rawDueDate !== 'string' && typeof rawDueDate !== 'number' && !(rawDueDate instanceof Date)) {
    throw new HttpError(400, 'Invalid dueDate');
  }
  const parsed = new Date(rawDueDate);
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, 'Invalid dueDate');
  }
  return parsed;
}

function validateAssigneeId(rawAssigneeId: unknown, project: IProject): Types.ObjectId | null {
  if (rawAssigneeId === null || rawAssigneeId === '') return null;
  const assigneeId = parseObjectId(rawAssigneeId, 'assigneeId');
  if (!isProjectMember(project, assigneeId)) {
    throw new HttpError(400, 'Assignee must be a member of the project');
  }
  return assigneeId;
}

function checkTaskPatchPermissions(
  role: ProjectRole,
  task: ITask,
  userId: Types.ObjectId,
  body: Record<string, unknown>
): void {
  if (role === 'owner') return;

  if ('assigneeId' in body) {
    throw new HttpError(403, 'Only project owners can assign tasks');
  }

  const nonStatusFields = ['title', 'description', 'priority', 'dueDate'] as const;
  const modifiesNonStatus = nonStatusFields.some((field) => field in body);
  if (modifiesNonStatus && !task.createdBy.equals(userId)) {
    throw new HttpError(403, 'Members can only change status on tasks created by others');
  }
}

projectsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';

    if (!name || name.length > 120) {
      throw new HttpError(400, 'Project name must be between 1 and 120 characters');
    }

    const project = await Project.create({
      name,
      description,
      ownerId: user._id,
      members: [{ userId: user._id, role: 'owner' }],
    });

    res.status(201).json({ project });
  })
);

projectsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const projects = await Project.find({ 'members.userId': user._id }).sort({ createdAt: -1 });
    res.status(200).json({ projects });
  })
);

projectsRouter.get(
  '/:projectId',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id);
    res.status(200).json({ project });
  })
);

projectsRouter.get(
  '/:projectId/members',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id);

    const userIds = project.members.map((m) => m.userId);
    const users = await User.find({ _id: { $in: userIds } }).select('_id name email');
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const members = project.members.map((entry) => {
      const profile = userMap.get(entry.userId.toString());
      return {
        id: entry.userId.toString(),
        role: entry.role,
        name: profile?.name ?? 'Unknown User',
        email: profile?.email ?? '',
      };
    });

    res.status(200).json({ members });
  })
);

projectsRouter.post(
  '/:projectId/members',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id, 'owner');

    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email) {
      throw new HttpError(400, 'Member email is required');
    }

    const memberUser = await User.findOne({ email });
    if (!memberUser) {
      throw new HttpError(404, 'User with this email was not found');
    }

    if (isProjectMember(project, memberUser._id)) {
      throw new HttpError(409, 'User is already a member of this project');
    }

    project.members.push({ userId: memberUser._id, role: 'member' });
    await project.save();

    res.status(200).json({ project });
  })
);

projectsRouter.delete(
  '/:projectId/members/:userId',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id, 'owner');
    const targetUserId = parseObjectId(req.params.userId, 'userId');

    if (project.ownerId.equals(targetUserId)) {
      throw new HttpError(400, 'Cannot remove the project owner');
    }

    if (!isProjectMember(project, targetUserId)) {
      throw new HttpError(404, 'User is not a member of this project');
    }

    await runInTransaction(async (session) => {
      await Project.updateOne(
        { _id: project._id },
        { $pull: { members: { userId: targetUserId } } },
        { session: session ?? undefined }
      );

      await Task.updateMany(
        { projectId: project._id, assigneeId: targetUserId },
        { $set: { assigneeId: null } },
        { session: session ?? undefined }
      );
    });

    res.status(200).json({ message: 'Member removed' });
  })
);

projectsRouter.post(
  '/:projectId/tasks',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project, role } = await loadProjectWithAccess(req.params.projectId, user._id);
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (role !== 'owner' && body.assigneeId !== undefined && body.assigneeId !== null) {
      throw new HttpError(403, 'Only project owners can assign tasks');
    }

    const title = validateTitle(body.title);
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const status = body.status !== undefined ? validateStatus(body.status) : 'Backlog';
    const priority = body.priority !== undefined ? validatePriority(body.priority) : 'Medium';
    const dueDate = body.dueDate !== undefined ? validateDueDate(body.dueDate) : null;
    const assigneeId =
      body.assigneeId !== undefined ? validateAssigneeId(body.assigneeId, project) : null;

    const createdTask = await runInTransaction(async (session) => {
      const [task] = await Task.create(
        [
          {
            projectId: project._id,
            title,
            description,
            status,
            priority,
            priorityRank: PRIORITY_RANK[priority],
            dueDate,
            assigneeId,
            createdBy: user._id,
            version: 0,
          },
        ],
        { session: session ?? undefined }
      );

      await ActivityLog.create(
        [
          {
            projectId: project._id,
            taskId: task._id,
            actorId: user._id,
            action: 'TASK_CREATED',
            metadata: { title: task.title, status: task.status },
          },
        ],
        { session: session ?? undefined }
      );

      return task;
    });

    res.status(201).json({ task: createdTask });
  })
);

projectsRouter.get(
  '/:projectId/tasks',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id);

    const filter: Record<string, unknown> = { projectId: project._id };

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const regex = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [{ title: regex }, { description: regex }];
    }

    let statusFilter: TaskStatus | null = null;
    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      statusFilter = validateStatus(req.query.status.trim());
      filter.status = statusFilter;
    }

    if (typeof req.query.priority === 'string' && req.query.priority.trim()) {
      filter.priority = validatePriority(req.query.priority.trim());
    }

    if (typeof req.query.assigneeId === 'string' && req.query.assigneeId.trim()) {
      filter.assigneeId =
        req.query.assigneeId === 'unassigned'
          ? null
          : parseObjectId(req.query.assigneeId, 'assigneeId');
    }

    if (req.query.overdue === 'true') {
      filter.dueDate = { $ne: null, $lt: new Date() };
      if (!statusFilter) {
        filter.status = { $ne: 'Done' };
      } else if (statusFilter === 'Done') {
        // Completed tasks are never overdue; force an empty match set.
        filter._id = { $in: [] };
      }
    }

    const rawSortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
    const sortField = TASK_SORT_FIELDS[rawSortBy] ?? 'createdAt';
    const sortDir = req.query.sortOrder === 'asc' ? 1 : -1;

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const [tasks, total] = await Promise.all([
      Task.find(filter).sort({ [sortField]: sortDir, _id: 1 }).skip(skip).limit(limit),
      Task.countDocuments(filter),
    ]);

    res.status(200).json({
      tasks,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  })
);

projectsRouter.get(
  '/:projectId/tasks/:taskId',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id);
    const taskId = parseObjectId(req.params.taskId, 'taskId');

    const task = await Task.findOne({ _id: taskId, projectId: project._id });
    if (!task) {
      throw new HttpError(404, 'Task not found');
    }

    res.status(200).json({ task });
  })
);

projectsRouter.patch(
  '/:projectId/tasks/:taskId',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project, role } = await loadProjectWithAccess(req.params.projectId, user._id);
    const taskId = parseObjectId(req.params.taskId, 'taskId');

    const existingTask = await Task.findOne({ _id: taskId, projectId: project._id });
    if (!existingTask) {
      throw new HttpError(404, 'Task not found');
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    checkTaskPatchPermissions(role, existingTask, user._id, body);

    if (typeof body.version !== 'number' || !Number.isInteger(body.version) || body.version < 0) {
      throw new HttpError(400, 'A valid non-negative integer version is required');
    }

    const updateFields: Record<string, unknown> = {};
    if ('title' in body) {
      updateFields.title = validateTitle(body.title);
    }
    if ('description' in body) {
      if (typeof body.description !== 'string') {
        throw new HttpError(400, 'Description must be a string');
      }
      updateFields.description = body.description.trim();
    }
    if ('status' in body) {
      updateFields.status = validateStatus(body.status);
    }
    if ('priority' in body) {
      const priority = validatePriority(body.priority);
      updateFields.priority = priority;
      updateFields.priorityRank = PRIORITY_RANK[priority];
    }
    if ('dueDate' in body) {
      updateFields.dueDate = validateDueDate(body.dueDate);
    }
    if ('assigneeId' in body) {
      updateFields.assigneeId = validateAssigneeId(body.assigneeId, project);
    }

    const updatedTask = await runInTransaction(async (session) => {
      const updated = await Task.findOneAndUpdate(
        { _id: existingTask._id, projectId: project._id, version: body.version as number },
        { $set: updateFields, $inc: { version: 1 } },
        { returnDocument: 'after', runValidators: true, session: session ?? undefined }
      );

      if (!updated) {
        throw new HttpError(409, 'Conflict: task was modified by another request');
      }

      const action =
        'status' in updateFields && updated.status !== existingTask.status
          ? 'STATUS_CHANGED'
          : 'assigneeId' in updateFields &&
              String(updated.assigneeId) !== String(existingTask.assigneeId)
            ? 'ASSIGNEE_CHANGED'
            : 'TASK_UPDATED';

      await ActivityLog.create(
        [
          {
            projectId: project._id,
            taskId: updated._id,
            actorId: user._id,
            action,
            metadata: {
              previousStatus: existingTask.status,
              newStatus: updated.status,
            },
          },
        ],
        { session: session ?? undefined }
      );

      return updated;
    });

    res.status(200).json({ task: updatedTask });
  })
);

projectsRouter.get(
  '/:projectId/activity',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { project } = await loadProjectWithAccess(req.params.projectId, user._id);

    const activities = await ActivityLog.find({ projectId: project._id }).sort({ createdAt: -1 });
    res.status(200).json({ activities });
  })
);
