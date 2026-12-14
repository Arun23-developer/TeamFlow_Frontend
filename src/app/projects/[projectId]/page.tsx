import { Suspense } from 'react';
import { ProjectWorkspaceContent } from '@/components/ProjectWorkspace';

export default function ProjectWorkspacePage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
          Loading workspace...
        </p>
      }
    >
      <ProjectWorkspaceContent />
    </Suspense>
  );
}
