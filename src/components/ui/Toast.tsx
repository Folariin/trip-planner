"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { Result } from "@/lib/api/types";

type Tone = "info" | "success" | "error";
interface ToastMessage {
  id: number;
  text: string;
  tone: Tone;
}

interface ToastApi {
  show: (text: string, tone?: Tone) => void;
  /** Show a write's result: its error message, or `success` if it worked. */
  showResult: <T>(result: Result<T>, success: string) => boolean;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextId = useRef(1);

  const show = useCallback((text: string, tone: Tone = "info") => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 3500);
  }, []);

  const showResult = useCallback(
    <T,>(result: Result<T>, success: string) => {
      if (result.ok) {
        show(success, "success");
        return true;
      }
      show(
        result.error.code === "not_implemented" ? `${result.error.message}. This is a preview.` : result.error.message,
        result.error.code === "not_implemented" ? "info" : "error",
      );
      return false;
    },
    [show],
  );

  return (
    <ToastContext.Provider value={{ show, showResult }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-50 mx-auto flex max-w-md flex-col gap-2 px-4"
      >
        {toasts.map((t) => (
          <p
            key={t.id}
            className={`animate-rise rounded-2xl px-4 py-3 text-sm font-medium shadow-lg ${
              t.tone === "error" ? "bg-owe text-white" : t.tone === "success" ? "bg-brand text-white" : "bg-ink text-white"
            }`}
          >
            {t.text}
          </p>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
