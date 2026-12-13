"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { Item } from "@/lib/api/types";
import { upcomingItems, viewerCalendarDate } from "@/lib/api/upcoming-items";
import { formatDay, formatTime } from "@/lib/format";

function subscribe(update: () => void) {
  const timer = window.setInterval(update, 60_000);
  window.addEventListener("focus", update);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", update);
  };
}

const noBrowserDate = () => null;

export function UpcomingItems({ tripPath, items }: {
  tripPath: string;
  items: Pick<Item, "id" | "title" | "status" | "day" | "startTime">[];
}) {
  const today = useSyncExternalStore<string | null>(subscribe, viewerCalendarDate, noBrowserDate);
  if (!today) return <p className="text-sm text-muted" aria-live="polite">Loading upcoming dates…</p>;
  const upcoming = upcomingItems(items, today);
  if (!upcoming.length) return <p className="text-sm text-muted">No upcoming dated items.</p>;

  return <ul className="divide-y divide-line-soft">
    {upcoming.map((item) => <li key={item.id}>
      <Link href={tripPath + "/plan?day=" + item.day} className="flex items-center justify-between gap-2 py-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold">{item.title}</p>
          <p className="text-sm text-muted">{formatDay(item.day)}{item.startTime ? " · " + formatTime(item.startTime) : ""}</p>
        </div>
        <StatusBadge status={item.status} />
      </Link>
    </li>)}
  </ul>;
}
