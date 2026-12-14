import { getUserRefName, type ActivityItem, type TaskStatus } from '@/lib/api';

export function serializeDueDateInput(ymd: string, existingIso?: string | null): string | null {
  if (!ymd) return null;
  if (existingIso && existingIso.slice(0, 10) === ymd) {
    return existingIso;
  }
  return `${ymd}T23:59:59.999Z`;
}

export function formatDueDateUTC(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return parsed.toLocaleDateString(undefined, { timeZone: 'UTC' });
}

export function isTaskOverdue(task: { dueDate: string | null; status: TaskStatus }): boolean {
  if (!task.dueDate || task.status === 'Done') {
    return false;
  }
  const parsed = new Date(task.dueDate);
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now();
}

export function formatActivityDetail(
  item: ActivityItem,
  memberNameById: Map<string, string>
): string | null {
  if (item.action === 'STATUS_CHANGED') {
    const prev = typeof item.previousValue === 'string' ? item.previousValue : '—';
    const next = typeof item.newValue === 'string' ? item.newValue : '—';
    return `${prev} → ${next}`;
  }

  if (item.action === 'ASSIGNEE_CHANGED') {
    const resolveAssigneeLabel = (val: unknown) => {
      if (typeof val !== 'string' || !val) return 'Unassigned';
      return getUserRefName(val, memberNameById, 'Former member');
    };
    return `${resolveAssigneeLabel(item.previousValue)} → ${resolveAssigneeLabel(item.newValue)}`;
  }

  if (item.action === 'MEMBER_ADDED' && item.newValue && typeof item.newValue === 'object') {
    const added = item.newValue as { name?: unknown; email?: unknown };
    const name = typeof added.name === 'string' ? added.name : '';
    const email = typeof added.email === 'string' ? added.email : '';
    if (name && email) return `Added ${name} (${email})`;
    if (email || name) return `Added ${name || email}`;
  }

  if (
    item.action === 'MEMBER_REMOVED' &&
    item.previousValue &&
    typeof item.previousValue === 'object'
  ) {
    const removed = item.previousValue as { name?: unknown; email?: unknown };
    const name = typeof removed.name === 'string' ? removed.name : '';
    const email = typeof removed.email === 'string' ? removed.email : '';
    if (name && email) return `Removed ${name} (${email})`;
    if (email || name) return `Removed ${name || email}`;
  }

  return null;
}
