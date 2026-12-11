"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SuccessEffect } from "@/lib/api/effects";
import type { Result } from "@/lib/api/types";
import { useToast } from "./ui/Toast";

/**
 * Runs a write the same way everywhere:
 * - ignores repeat taps while one is in flight (busy)
 * - on failure, shows the error (including "not connected yet" in the preview)
 * - on success, shows the effect's message, navigates if it says to, and refreshes server data
 */
export function useMutation() {
  const router = useRouter();
  const { show, showResult } = useToast();
  const [busy, setBusy] = useState(false);

  async function run<T>(call: () => Promise<Result<T>>, effect: (data: T) => SuccessEffect): Promise<boolean> {
    if (busy) return false;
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
      show("Something went wrong. Nothing was saved.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy };
}
