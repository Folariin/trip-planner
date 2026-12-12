import type { ItemStatus } from "@/lib/api/types";

const STYLES: Record<ItemStatus, string> = {
  proposed: "border border-dashed border-muted text-muted",
  planned: "bg-brand-soft text-brand-ink",
  booked: "bg-brand text-white",
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  return (
    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold ${STYLES[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  proposed: "Proposed",
  planned: "Planned",
  booked: "Booked",
};
