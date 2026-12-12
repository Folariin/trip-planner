"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useMutation } from "@/components/useMutation";
import { saveMyName } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { DISPLAY_NAME_INPUT_MAX, checkDisplayName } from "@/lib/displayName";

/**
 * Asks for your name. Saving it is an intentional action, so it's where a new visitor gets an
 * (anonymous) account: nothing is created by just visiting. Saving again renames you.
 */
export function NameSheet({ currentName, onClose, onSaved, cancelLabel }: { currentName: string | null; onClose: () => void; onSaved?: () => void; cancelLabel?: string }) {
  const { run, busy: saving } = useMutation();
  const [name, setName] = useState(currentName ?? "");
  const [tried, setTried] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const check = checkDisplayName(name);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!check.ok || saving) return;
    if (await run(() => saveMyName(check.name), onSuccess.saveMyName)) {
      onClose();
      onSaved?.();
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40" onClick={() => !saving && onClose()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
        noValidate
        className="flex w-full max-w-md flex-col gap-3 rounded-t-3xl bg-surface p-5 pb-8"
      >
        <h2 id={titleId} className="font-display text-xl font-bold">
          {currentName ? "Change your name" : "What should friends call you?"}
        </h2>
        <label htmlFor="your-name" className="text-[11px] font-semibold tracking-wider text-muted uppercase">
          Your name
        </label>
        <input
          ref={input}
          id="your-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="What should everyone call you?"
          autoComplete="given-name"
          maxLength={DISPLAY_NAME_INPUT_MAX}
          className="h-12 border-b-2 border-ink bg-transparent font-display text-2xl font-bold outline-none placeholder:text-base placeholder:font-normal placeholder:text-muted"
          aria-invalid={tried && !check.ok}
          aria-describedby="your-name-error"
        />
        {tried && !check.ok && <p id="your-name-error" className="text-sm font-medium text-owe">{check.message}</p>}
        <button type="submit" disabled={saving} className="mt-2 h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60">
          {saving ? "Saving…" : "Save"}
        </button>
        {cancelLabel && (
          <button type="button" disabled={saving} onClick={onClose} className="h-11 font-semibold text-brand">
            {cancelLabel}
          </button>
        )}
        {!currentName && (
          <p className="text-center text-sm text-muted">No account or email needed. We’ll remember you on this device.</p>
        )}
      </form>
    </div>
  );
}
