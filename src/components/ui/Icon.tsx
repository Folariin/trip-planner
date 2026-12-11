import type { ItemType } from "@/lib/api/types";

const PATHS = {
  back: "M15 18l-6-6 6-6",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12l5 5L20 7",
  copy: "M9 9h10v10H9zM5 15V5h10",
  link: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
  info: "M12 11v5M12 8h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  stay: "M3 20v-8l9-7 9 7v8M9 20v-6h6v6",
  transport: "M5 16h14M6 16l1.5-6h9L18 16M7 19v-3M17 19v-3M8 13h.01M16 13h.01",
  food: "M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9",
  activity: "M3 20l6-10 4 6 3-4 5 8z",
  other: "M6 6h15l-2 9H8L6 3H3M9 20h.01M18 20h.01",
  delete: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, strokeWidth = 2 }: { name: IconName; size?: number; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export const ITEM_TYPE_STYLE: Record<ItemType, { bg: string; fg: string; label: string }> = {
  stay: { bg: "#DCEBFF", fg: "#1E3A8A", label: "Stay" },
  transport: { bg: "#FDE7D3", fg: "#9A3412", label: "Transport" },
  food: { bg: "#FCE4EC", fg: "#9D174D", label: "Food" },
  activity: { bg: "#E4F5E8", fg: "#166534", label: "Activity" },
  other: { bg: "#EEF0EC", fg: "#3A3F46", label: "Other" },
};
