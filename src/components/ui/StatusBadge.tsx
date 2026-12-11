import type { ItemStatus } from "@/lib/api/types";

const STYLES: Record<ItemStatus, { label: string; className: string }> = {
  proposed: { label: "Idea", className: "border border-dashed border-muted text-muted" },
  planned: { label: "Planned", className: "bg-brand-soft text-brand-ink" },
  booked: { label: "Booked", className: "bg-brand text-white" },
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  const s = STYLES[status];
  return (
    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold ${s.className}`}>
      {s.label}
    </span>
  );
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  proposed: "Idea",
  planned: "Planned",
  booked: "Booked",
};
