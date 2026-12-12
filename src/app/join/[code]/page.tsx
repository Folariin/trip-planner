import { notFound } from "next/navigation";
import { AvatarStack } from "@/components/ui/Avatar";
import { getTripPreview } from "@/lib/api/server";
import { formatDateRange } from "@/lib/format";
import { JoinForm } from "./JoinForm";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const preview = await getTripPreview(code);
  if (!preview) notFound();

  const inviter = preview.memberNames[0] ?? "A friend";
  const city = (preview.destination ?? preview.name).split(",")[0];
  const people = preview.memberNames.map((name) => ({ id: name.toLowerCase(), name }));

  return (
    <main className="flex flex-1 flex-col gap-6 bg-brand px-5 pb-6 pt-10">
      <div className="text-white">
        <p className="text-base font-medium text-brand-tint">{inviter} invited you to</p>
        <h1 className="mt-1 font-display text-4xl leading-none font-bold tracking-tight">{preview.name}</h1>
      </div>

      <section aria-label="Trip ticket" className="rounded-3xl bg-surface">
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-end justify-between">
            <TicketField label="From" value="You" big />
            <svg width="40" height="24" viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="mb-2 text-muted">
              <path d="M2 12h34M28 4l8 8-8 8" />
            </svg>
            <TicketField label="To" value={city.slice(0, 3).toUpperCase()} big alignEnd />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <TicketField label="Dates" value={formatDateRange(preview.startDate, preview.endDate)} />
            <TicketField label="Invited by" value={inviter} />
            <TicketField label="Going" value={`${preview.memberNames.length} so far`} />
          </div>
          <div className="flex items-center gap-2 text-sm text-muted">
            <AvatarStack people={people} />
            <span>{preview.memberNames.join(", ")}</span>
          </div>
        </div>
        <div className="flex items-center" aria-hidden="true">
          <span className="-ml-3 size-6 rounded-full bg-brand" />
          <span className="flex-1 border-t-2 border-dashed border-line" />
          <span className="-mr-3 size-6 rounded-full bg-brand" />
        </div>
        <JoinForm code={code} tripId={preview.tripId} />
      </section>
    </main>
  );
}

function TicketField({ label, value, big, alignEnd }: { label: string; value: string; big?: boolean; alignEnd?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col ${alignEnd ? "items-end" : ""}`}>
      <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">{label}</span>
      <span className={big ? "font-display text-4xl font-bold tracking-tight" : "truncate text-[15px] font-bold"}>{value}</span>
    </div>
  );
}
