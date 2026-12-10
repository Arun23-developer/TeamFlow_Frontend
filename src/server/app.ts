import cookieParser from 'cookie-parser';
import express from 'express';
import { authRouter } from './routes/auth';
import { projectsRouter } from './routes/projects';
import { tasksRouter } from './routes/tasks';
import { errorHandler } from './utils/http';

/** Configured Express application for TeamFlow API endpoints. */
export const app = express();

app.use(express.json());
app.use(cookieParser());

app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/tasks', tasksRouter);

app.use(errorHandler);
