const PALETTE = [
  { bg: "#DCEBFF", fg: "#1E3A8A" },
  { bg: "#FDE7D3", fg: "#9A3412" },
  { bg: "#E4F5E8", fg: "#166534" },
  { bg: "#EDE7FB", fg: "#5B21B6" },
  { bg: "#FCE4EC", fg: "#9D174D" },
  { bg: "#E0F2F1", fg: "#115E59" },
];

/** Same person, same colour, everywhere. */
export function avatarColors(id: string) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

const SIZES = { sm: "size-7 text-[11px]", md: "size-9 text-sm", lg: "size-11 text-base" };

export function Avatar({
  id,
  name,
  size = "md",
  ring = false,
  dimmed = false,
}: {
  id: string;
  name: string;
  size?: keyof typeof SIZES;
  ring?: boolean;
  dimmed?: boolean;
}) {
  const c = avatarColors(id);
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold ${SIZES[size]} ${
        ring ? "ring-2 ring-white" : ""
      } ${dimmed ? "opacity-40" : ""}`}
      style={{ backgroundColor: c.bg, color: c.fg }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function AvatarStack({ people, max = 5 }: { people: { id: string; name: string }[]; max?: number }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex items-center" role="img" aria-label={people.map((p) => p.name).join(", ")}>
      {shown.map((p, i) => (
        <span key={p.id} className={i === 0 ? "" : "-ml-2"}>
          <Avatar id={p.id} name={p.name} size="sm" ring />
        </span>
      ))}
      {extra > 0 && <span className="ml-1.5 text-xs font-medium text-muted">+{extra}</span>}
    </span>
  );
}
