import { IS_PREVIEW } from "@/lib/api";

/** Reminds testers that they're looking at sample data. Disappears once the API is connected. */
export function PreviewBanner() {
  if (!IS_PREVIEW) return null;
  return (
    <p className="bg-ink px-4 py-2 text-center text-xs font-medium text-white">
      Preview: sample data. Saving isn’t connected yet.
    </p>
  );
}
