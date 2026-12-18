export type ShadowPrintJobRef = { id: string; parentId?: string | null };

export function filterShadowPrintJobsForSession<T extends ShadowPrintJobRef>(jobs: T[], sessionId: string): T[] {
  const prefix = `shadow:${sessionId}:event:`;
  return jobs.filter(job => job.id.startsWith(prefix) || job.parentId?.startsWith(prefix) === true);
}
