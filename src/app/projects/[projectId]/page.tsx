import { Suspense } from 'react';
import { ProjectWorkspaceContent } from '@/components/ProjectWorkspace';

export default function ProjectWorkspacePage() {
  return (
    <Suspense
      fallback={<p className="py-12 text-center text-sm text-slate-500">Loading workspace...</p>}
    >
      <ProjectWorkspaceContent />
    </Suspense>
  );
}
