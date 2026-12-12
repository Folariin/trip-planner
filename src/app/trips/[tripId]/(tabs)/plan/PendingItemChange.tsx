import { pendingItemLabel, pendingItemMessage, type PendingItemRequest } from "@/lib/api/item-request";

export function PendingItemChange({ pending, busy, retry, abandon }: {
  pending: PendingItemRequest;
  busy: boolean;
  retry?: () => void;
  abandon: () => void;
}) {
  return (
    <section aria-label="Pending itinerary change" className="rounded-xl border border-line p-3 text-sm">
      <p className="break-words font-semibold">{pendingItemLabel(pending)}</p>
      <p role="status">{pendingItemMessage(!!retry, busy)}</p>
      {!busy && <div className="mt-2 flex flex-wrap gap-3">
        {retry && <button type="button" onClick={retry} className="min-h-10 font-semibold text-brand">Retry change</button>}
        <button type="button" onClick={abandon} className="min-h-10 font-semibold text-muted">Abandon retry</button>
      </div>}
    </section>
  );
}
