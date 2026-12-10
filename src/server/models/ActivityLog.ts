import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export const ACTIVITY_ACTIONS = [
  'TASK_CREATED',
  'TASK_UPDATED',
  'STATUS_CHANGED',
  'ASSIGNEE_CHANGED',
  'COMMENT_ADDED',
] as const;

export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export interface IActivityLog extends Document {
  projectId: Types.ObjectId;
  taskId: Types.ObjectId;
  actorId: Types.ObjectId;
  action: ActivityAction;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const activityLogSchema = new Schema<IActivityLog>(
  {
    projectId: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    taskId: {
      type: Schema.Types.ObjectId,
      ref: 'Task',
      required: true,
      index: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      enum: ACTIVITY_ACTIONS,
      required: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

export const ActivityLog: Model<IActivityLog> =
  mongoose.models.ActivityLog ||
  mongoose.model<IActivityLog>('ActivityLog', activityLogSchema);
