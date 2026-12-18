"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "overview", label: "Overview" },
  { href: "plan", label: "Plan" },
  { href: "money", label: "Money" },
  { href: "people", label: "People" },
  { href: "activity", label: "Activity" },
];

/** Bottom tab bar inside a trip: within thumb reach on a phone. */
export function TabBar({ tripId }: { tripId: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Trip sections" className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-4 pb-4">
      <div className="grid grid-cols-5 gap-1.5 rounded-3xl border border-line bg-surface p-1.5 shadow-lg">
        {TABS.map((tab) => {
          const href = `/trips/${tripId}/${tab.href}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={tab.href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex h-12 items-center justify-center rounded-[18px] text-[11px] min-[360px]:text-xs sm:text-sm font-semibold transition-colors ${
                active ? "bg-brand text-white" : "text-ink hover:bg-ground"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
