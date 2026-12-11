import Link from "next/link";
import { Icon } from "./ui/Icon";

/** Simple header for full-screen steps (add a cost, catch up, new trip). */
export function ScreenHeader({ backHref, backLabel, title }: { backHref: string; backLabel: string; title?: string }) {
  return (
    <header className="flex items-center gap-2 px-3 pt-3">
      <Link href={backHref} aria-label={backLabel} className="flex size-11 items-center justify-center rounded-full hover:bg-line">
        <Icon name="back" size={22} />
      </Link>
      {title && <span className="text-base font-semibold">{title}</span>}
    </header>
  );
}
