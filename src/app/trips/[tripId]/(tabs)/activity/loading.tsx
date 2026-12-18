import { Skeleton } from "@/components/ui/EmptyState";

export default function ActivityLoading() {
  return <section aria-busy="true" aria-label="Loading activity" className="grid gap-3">
    <h2 className="font-display text-2xl font-bold">Activity</h2>
    <p role="status" className="text-sm text-muted">Loading activity…</p>
    <Skeleton className="h-20" />
    <Skeleton className="h-20" />
  </section>;
}
