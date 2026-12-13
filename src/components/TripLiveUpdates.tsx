"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { createLiveRefresh } from "@/lib/api/live-refresh";

type Connection = "connecting" | "live" | "reconnecting" | "identity-changed";

/** A single trip-scoped subscription survives tab navigation in the shared layout. */
export function TripLiveUpdates({ tripId, expectedUser, enabled, children }: {
  tripId: string;
  expectedUser: string;
  enabled: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [connection, setConnection] = useState<Connection>("connecting");

  useEffect(() => {
    if (!enabled) return;
    const client = createClient();
    let active = true;
    let identityChanged = false;
    let channel: RealtimeChannel | undefined;
    let authTimer: ReturnType<typeof setTimeout> | undefined;
    let removing = false;
    let retryAfter = 0;
    let verifiedIdentity = false;
    let subscribed = false;
    const visible = () => document.visibilityState === "visible" && navigator.onLine;
    const refresh = createLiveRefresh(() => router.refresh(), visible);
    const reconcile = () => refresh.request();

    function stopChannel() {
      const previous = channel;
      channel = undefined;
      subscribed = false;
      if (!previous) return;
      removing = true;
      // A failed leave still needs local channel teardown.
      void client.removeChannel(previous).catch(() => undefined).then((status) => {
        if (status !== "ok") previous.teardown();
        removing = false;
      });
    }
    function invalidateIdentity() {
      identityChanged = true;
      refresh.dispose();
      // Defer Supabase operations until outside its auth callback.
      authTimer = setTimeout(stopChannel, 0);
      setConnection("identity-changed");
    }
    function connect() {
      if (!active || identityChanged || !verifiedIdentity || channel || removing || Date.now() < retryAfter || !navigator.onLine) return;
      // A Phoenix join can succeed before the WAL subscription is installed.
      const next = client.channel("trip-activity:" + tripId + ":" + crypto.randomUUID(), {
        config: { postgres_changes_options: { wait: true } },
      });
      channel = next;
      next.on("postgres_changes", {
        event: "INSERT", schema: "public", table: "activity", filter: "trip_id=eq." + tripId,
      }, (event) => {
        if (active && !identityChanged && channel === next && event.new.trip_id === tripId) reconcile();
      }).subscribe((status) => {
        if (!active || identityChanged || channel !== next) return;
        if (status === "SUBSCRIBED") {
          subscribed = true;
          setConnection(navigator.onLine ? "live" : "reconnecting");
          // Covers changes between the server render and subscription, or while disconnected.
          reconcile();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          subscribed = false;
          setConnection("reconnecting");
          reconcile();
          if (status === "CLOSED") {
            // SDK rejoin covers errors. A terminal close can start a new
            // channel on a later recovery check, at most once per 30 seconds.
            retryAfter = Date.now() + 30_000;
            stopChannel();
          }
        }
      });
    }

    // Do not call other Supabase operations inside the auth callback itself.
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (!active || identityChanged) return;
      if (authTimer !== undefined) clearTimeout(authTimer);
      if (session?.user.id !== expectedUser) {
        invalidateIdentity();
        return;
      }
      verifiedIdentity = true;
      authTimer = setTimeout(() => {
        authTimer = undefined;
        connect();
      }, 0);
    });

    const recover = () => {
      if (!active || identityChanged) return;
      reconcile();
      if (visible()) {
        if (subscribed) setConnection("live");
        connect();
      }
      // Supabase handles reconnect/rejoin of errored channels itself.
    };
    const offline = () => {
      if (active && !identityChanged) setConnection("reconnecting");
    };
    window.addEventListener("focus", recover);
    window.addEventListener("online", recover);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", recover);
    const interval = setInterval(recover, 30_000);
    return () => {
      active = false;
      subscription.unsubscribe();
      if (authTimer !== undefined) clearTimeout(authTimer);
      refresh.dispose();
      clearInterval(interval);
      window.removeEventListener("focus", recover);
      window.removeEventListener("online", recover);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", recover);
      stopChannel();
    };
  }, [enabled, expectedUser, tripId, router]);

  if (!enabled) return <>{children}</>;
  if (connection === "identity-changed") return (
    <main className="p-5">
      <p role="status">Your signed-in profile changed. Reload to open the trip with your current profile.</p>
      <button type="button" className="mt-3 min-h-11 font-semibold text-brand" onClick={() => window.location.reload()}>Reload trip</button>
    </main>
  );
  return <>
    {children}
    <p role="status" className="px-4 py-1 text-xs text-muted">
      {connection === "live" ? "Live updates connected" : connection === "connecting" ? "Connecting live updates…" : "Reconnecting live updates · checking for changes"}
    </p>
  </>;
}
