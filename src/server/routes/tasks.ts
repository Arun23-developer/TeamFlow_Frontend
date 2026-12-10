import { Router } from 'express';
import { ActivityLog } from '../models/ActivityLog';
import { Comment } from '../models/Comment';
import { Task } from '../models/Task';
import { getAuthUser, requireAuth } from '../middleware/auth';
import { loadProjectWithAccess } from '../middleware/projectAccess';
import { runInTransaction } from '../utils/db';
import { HttpError, asyncHandler, parseObjectId } from '../utils/http';

export const tasksRouter = Router();

tasksRouter.use(requireAuth);

async function loadTaskWithProjectAccess(rawTaskId: unknown, userId: Parameters<typeof loadProjectWithAccess>[1]) {
  const taskId = parseObjectId(rawTaskId, 'taskId');
  const task = await Task.findById(taskId);
  if (!task) {
    throw new HttpError(404, 'Task not found');
  }

  const { project, role } = await loadProjectWithAccess(task.projectId.toString(), userId);
  return { task, project, role };
}

tasksRouter.post(
  '/:taskId/comments',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { task, project } = await loadTaskWithProjectAccess(req.params.taskId, user._id);

    const body = (req.body ?? {}) as Record<string, unknown>;
    const commentBody = typeof body.body === 'string' ? body.body.trim() : '';
    if (!commentBody || commentBody.length > 2000) {
      throw new HttpError(400, 'Comment body must be between 1 and 2000 characters');
    }

    const comment = await runInTransaction(async (session) => {
      const [created] = await Comment.create(
        [
          {
            taskId: task._id,
            projectId: project._id,
            authorId: user._id,
            body: commentBody,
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
            action: 'COMMENT_ADDED',
            metadata: { commentId: created._id },
          },
        ],
        { session: session ?? undefined }
      );

      return created;
    });

    res.status(201).json({ comment });
  })
);

tasksRouter.get(
  '/:taskId/comments',
  asyncHandler(async (req, res) => {
    const user = getAuthUser(req);
    const { task } = await loadTaskWithProjectAccess(req.params.taskId, user._id);

    const comments = await Comment.find({ taskId: task._id }).sort({ createdAt: 1 });
    res.status(200).json({ comments });
  })
);
