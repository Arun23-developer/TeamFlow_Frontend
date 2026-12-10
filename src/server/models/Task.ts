import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export const TASK_STATUSES = ['Backlog', 'To Do', 'In Progress', 'In Review', 'Done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const PRIORITY_RANK: Record<TaskPriority, number> = {
  Low: 1,
  Medium: 2,
  High: 3,
  Critical: 4,
};

export interface ITask extends Document {
  projectId: Types.ObjectId;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  priorityRank: number;
  dueDate: Date | null;
  assigneeId: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const taskSchema = new Schema<ITask>(
  {
    projectId: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 5000,
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'Backlog',
      required: true,
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: 'Medium',
      required: true,
    },
    priorityRank: {
      type: Number,
      default: PRIORITY_RANK.Medium,
      required: true,
    },
    dueDate: {
      type: Date,
      default: null,
    },
    assigneeId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    version: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  { timestamps: true }
);

// Keep priorityRank synchronized with priority so DB-level sorting reflects semantic order.
taskSchema.pre('validate', function syncPriorityRank() {
  if (this.priority && this.priority in PRIORITY_RANK) {
    this.priorityRank = PRIORITY_RANK[this.priority];
  }
});

taskSchema.index({ projectId: 1, status: 1, priorityRank: -1 });

export const Task: Model<ITask> =
  mongoose.models.Task || mongoose.model<ITask>('Task', taskSchema);
