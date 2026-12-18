import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { Member, Trip, TripExpense } from "@/lib/api/types";
import { canRemoveShare } from "@/lib/expenseEnrollment";
import { formatMoney } from "@/lib/format";

export async function EnrollmentNotices({ trip, viewer, expenses }: {
  trip: Trip; viewer: Member; expenses: TripExpense[];
}) {
  const client = await createClient();
  const query = client.from("activity").select("id,action,summary,ref_id,expense_split")
    .eq("trip_id", trip.id).in("action", ["expense.enrolled", "expense.unenrolled", "expense.participant_left"])
    .order("id", { ascending: false }).limit(30);
  if (viewer.role !== "organizer" || viewer.status !== "active") query.eq("expense_split->>payer", viewer.id);
  else query.or(`action.in.(expense.enrolled,expense.unenrolled),expense_split->>payer.eq.${viewer.id}`);
  const { data, error } = await query;
  if (error) return <p className="text-sm text-muted" role="status">Expense share notices are temporarily unavailable.</p>;
  if (!data?.length) return null;
  const names = new Map(trip.members.map((member) => [member.id, member.displayName]));
  const byId = new Map(expenses.map((expense) => [expense.id, expense]));
  const active = new Set(trip.members.filter((member) => member.status === "active").map((member) => member.id));
  const showShare = (value: unknown) => typeof value === "number" ? formatMoney(value, trip.currency) : "No share";
  return (
    <section aria-labelledby="share-notices-heading" className="grid gap-3 rounded-2xl border border-brand bg-brand-soft p-4">
      <h2 id="share-notices-heading" className="font-semibold">Expense share notices</h2>
      <ul className="divide-y divide-line">
        {data.map((notice) => {
          const split = notice.expense_split as { payer?: string; member?: string; revision?: number;
            before?: Record<string, number>; after?: Record<string, number> } | null;
          if (!split?.member || !split.payer || !notice.ref_id) return null;
          const expense = byId.get(notice.ref_id);
          const departed = notice.action === "expense.participant_left";
          const joined = notice.action === "expense.enrolled";
          const canUndo = joined && expense?.revision === split.revision && !!expense
            && canRemoveShare(expense, viewer, active, split.member);
          return (
            <li key={notice.id} className="grid gap-1 py-2 text-sm">
              {departed ? <p><strong>{names.get(split.member) ?? "Former member"}</strong> left the trip. Their recorded share of {notice.summary} stays {showShare(split.before?.[split.member])}.</p> : <>
              <p><strong>{names.get(split.member) ?? "Former member"}</strong> {joined ? "joined" : "was removed from"} {notice.summary}.</p>
              <p>{viewer.id === split.payer ? "Your share" : `${names.get(split.payer) ?? "Payer"}’s share`}: {showShare(split.before?.[split.payer])} → {showShare(split.after?.[split.payer])}</p>
              </>}
              {canUndo && <Link className="inline-flex min-h-11 items-center font-semibold text-brand"
                href={`/trips/${trip.id}/catch-up?remove=${expense.id}&member=${split.member}&revision=${expense.revision}`}>Review undo</Link>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
