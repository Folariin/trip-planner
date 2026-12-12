"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { SuccessEffect } from "@/lib/api/effects";
import type { Result } from "@/lib/api/types";
import { useToast } from "./ui/Toast";

/**
 * Runs a write the same way everywhere:
 * - ignores repeat taps while one is in flight (busy)
 * - on a known failure, shows the error (including "not connected yet" in the preview)
 * - if the request itself fails (network drop, timeout), the outcome is unknown: it may
 *   have been saved. It says so, and refreshes so the screen shows what's really there.
 * - on success, shows the effect's message, navigates if it says to, and refreshes server data
 */
export function useMutation() {
  const router = useRouter();
  const { show, showResult } = useToast();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function run<T>(call: () => Promise<Result<T>>, effect: (data: T) => SuccessEffect): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    try {
      const result = await call();
      if (!result.ok) {
        showResult(result, "");
        return false;
      }
      const next = effect(result.data);
      show(next.message, "success");
      if (next.navigate) router.push(next.navigate);
      if (next.refresh) router.refresh();
      return true;
    } catch {
      show("We couldn’t tell if that went through. Check the latest before trying again.", "error");
      router.refresh();
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { run, busy };
}
