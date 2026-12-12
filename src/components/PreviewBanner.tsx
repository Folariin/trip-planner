import { isDemoMode } from "@/lib/config";

/** Shown only in explicit demo mode (NEXT_PUBLIC_DATA_SOURCE=demo), so sample data is never mistaken for real data. */
export function PreviewBanner() {
  if (!isDemoMode()) return null;
  return (
    <p className="bg-ink px-4 py-2 text-center text-xs font-medium text-white">
      Demo mode: sample data. Nothing is saved.
    </p>
  );
}
