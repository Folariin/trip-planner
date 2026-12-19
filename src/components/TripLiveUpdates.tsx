"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { createLiveRefresh } from "@/lib/api/live-refresh";

type Connection = "connecting" | "live" | "reconnecting" | "identity-changed";

/** A single trip-scoped subscription survives tab navigation in the shared layout. */
export function TripLiveUpdates({ tripId, expectedUser, expectedStatus = "active", enabled, children }: {
  tripId: string;
  expectedUser: string;
  expectedStatus?: "active" | "left";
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
    const visible = () => document.visibilityState === "visible" && navigator.onLine;
    async function refreshAuthorized() {
      const { data, error } = await client.from("trip_members").select("status")
        .eq("trip_id", tripId).eq("user_id", expectedUser).maybeSingle();
      if (!active || identityChanged) return;
      if (!error && data?.status !== expectedStatus) window.location.reload();
      else router.refresh();
    }
    const refresh = createLiveRefresh(() => void refreshAuthorized(), visible);
    const reconcile = () => refresh.request();

    async function stopChannel() {
      const previous = channel;
      channel = undefined;
      if (!previous) return;
      removing = true;
      // A failed leave still needs local channel teardown.
      const status = await client.removeChannel(previous).catch(() => undefined);
      if (status !== "ok") previous.teardown();
      removing = false;
    }
    function invalidateIdentity() {
      identityChanged = true;
      refresh.dispose();
      // Defer Supabase operations until outside its auth callback.
      authTimer = setTimeout(() => void stopChannel(), 0);
      setConnection("identity-changed");
    }
    function connect() {
      if (!active || identityChanged || !verifiedIdentity || channel || removing || Date.now() < retryAfter || !navigator.onLine) return;
      // A Phoenix join can succeed before the WAL subscription is installed.
      const next = client.channel("trip-activity:" + tripId + ":" + crypto.randomUUID(), {
        config: { postgres_changes_options: { wait: true } },
      });
      channel = next;
      if (expectedStatus === "active") next.on("postgres_changes", {
        event: "INSERT", schema: "public", table: "activity", filter: "trip_id=eq." + tripId,
      }, (event) => {
        if (active && !identityChanged && channel === next && event.new.trip_id === tripId) reconcile();
      });
      next.on("postgres_changes", {
        event: "INSERT", schema: "public", table: "trip_member_updates", filter: "trip_id=eq." + tripId,
      }, (event) => {
        if (!active || identityChanged || channel !== next || event.new.user_id !== expectedUser || event.new.trip_id !== tripId) return;
        if (event.new.kind === "access") void refreshAuthorized();
        else reconcile();
      }).subscribe((status) => {
        if (!active || identityChanged || channel !== next) return;
        if (status === "SUBSCRIBED") {
          setConnection(navigator.onLine ? "live" : "reconnecting");
          // Covers changes between the server render and subscription, or while disconnected.
          reconcile();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnection("reconnecting");
          reconcile();
          if (status === "CLOSED") {
            // SDK rejoin covers errors. A terminal close can start a new
            // channel on a later recovery check, at most once per 30 seconds.
            retryAfter = Date.now() + 30_000;
            void stopChannel();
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
      if (visible()) connect();
      // Supabase handles reconnect/rejoin of errored channels itself.
    };
    const offline = () => {
      if (!active || identityChanged) return;
      setConnection("reconnecting");
      // Invalidate the old channel even if the SDK has not noticed transport loss.
      // If online returns during cleanup, connect as soon as cleanup finishes.
      void stopChannel().then(connect);
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("focus", recover);
    window.addEventListener("online", recover);
    window.addEventListener("offline", offline);
    window.addEventListener("pageshow", resume);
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
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", recover);
      void stopChannel();
    };
  }, [enabled, expectedUser, expectedStatus, tripId, router]);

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
