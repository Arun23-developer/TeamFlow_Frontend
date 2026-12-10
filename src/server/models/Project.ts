import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type ProjectRole = 'owner' | 'member';

export interface IProjectMember {
  userId: Types.ObjectId;
  role: ProjectRole;
}

export interface IProject extends Document {
  name: string;
  description: string;
  ownerId: Types.ObjectId;
  members: IProjectMember[];
  createdAt: Date;
  updatedAt: Date;
}

const projectMemberSchema = new Schema<IProjectMember>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['owner', 'member'],
      required: true,
    },
  },
  { _id: false }
);

const projectSchema = new Schema<IProject>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    members: {
      type: [projectMemberSchema],
      default: [],
    },
  },
  { timestamps: true }
);

projectSchema.index({ 'members.userId': 1 });

export const Project: Model<IProject> =
  mongoose.models.Project || mongoose.model<IProject>('Project', projectSchema);
