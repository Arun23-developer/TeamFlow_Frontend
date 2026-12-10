import { ActivityLog } from './models/ActivityLog';
import { Project } from './models/Project';
import { PRIORITY_RANK, Task } from './models/Task';
import { User } from './models/User';
import { hashPassword } from './utils/crypto';

/**
 * Idempotently ensure the default demo accounts and "Core Platform Revamp" project exist
 * for local development and E2E testing.
 */
export async function seedDemoData(): Promise<void> {
  let alice = await User.findOne({ email: 'alice@teamflow.dev' });
  if (!alice) {
    alice = await User.create({
      name: 'Alice Chen',
      email: 'alice@teamflow.dev',
      passwordHash: await hashPassword('Password123!'),
    });
  }

  let bob = await User.findOne({ email: 'bob@teamflow.dev' });
  if (!bob) {
    bob = await User.create({
      name: 'Bob Rivera',
      email: 'bob@teamflow.dev',
      passwordHash: await hashPassword('Password123!'),
    });
  }

  let project = await Project.findOne({
    name: 'Core Platform Revamp',
    ownerId: alice._id,
  });

  if (!project) {
    const createdProject = await Project.create({
      name: 'Core Platform Revamp',
      description: 'Unified task orchestration, RBAC enforcement, and real-time workspace UI.',
      ownerId: alice._id,
      members: [
        { userId: alice._id, role: 'owner' },
        { userId: bob._id, role: 'member' },
      ],
    });
    project = createdProject;

    const starterTasks = await Task.insertMany([
      {
        projectId: createdProject._id,
        title: 'Harden session cookie replay protection',
        description: 'Validate session tokens against MongoDB on every authenticated request.',
        status: 'In Progress',
        priority: 'Critical',
        priorityRank: PRIORITY_RANK.Critical,
        assigneeId: alice._id,
        createdBy: alice._id,
        version: 0,
      },
      {
        projectId: createdProject._id,
        title: 'Implement optimistic concurrency checks',
        description: 'Return 409 Conflict when PATCH requests carry a stale task version.',
        status: 'To Do',
        priority: 'High',
        priorityRank: PRIORITY_RANK.High,
        assigneeId: bob._id,
        createdBy: alice._id,
        version: 0,
      },
      {
        projectId: createdProject._id,
        title: 'Audit project activity log consistency',
        description: 'Ensure failed mutations never emit partial activity entries.',
        status: 'Backlog',
        priority: 'Medium',
        priorityRank: PRIORITY_RANK.Medium,
        assigneeId: null,
        createdBy: alice._id,
        version: 0,
      },
    ]);

    await ActivityLog.insertMany(
      starterTasks.map((task) => ({
        projectId: createdProject._id,
        taskId: task._id,
        actorId: alice._id,
        action: 'TASK_CREATED',
        metadata: { title: task.title, status: task.status },
      }))
    );
  }
}
