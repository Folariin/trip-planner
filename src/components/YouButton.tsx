"use client";

import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { NameSheet } from "@/components/NameSheet";
import type { CurrentUser } from "@/lib/api";

/** Your avatar (tap to rename), or, for a visitor, the button that asks for a name. */
export function YouButton({ me }: { me: CurrentUser | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {me ? (
        <button type="button" onClick={() => setOpen(true)} aria-label={`You: ${me.displayName}. Change your name`} className="rounded-full">
          <Avatar id={me.id} name={me.displayName} size="lg" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-11 rounded-full border-2 border-line bg-surface px-4 text-sm font-semibold"
        >
          Add your name
        </button>
      )}
      {open && <NameSheet currentName={me?.displayName ?? null} onClose={() => setOpen(false)} />}
    </>
  );
}
