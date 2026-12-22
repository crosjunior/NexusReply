"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { DashboardRole } from "@/lib/dashboard/roles";
import type { ProfileDashboardData } from "@/lib/dashboard/types";

const REALTIME_TABLES = [
  "crmv2_meetings",
  "crmv2_brand_assignments",
  "crmv2_sales_targets",
  "conversations",
  "messages",
  "deals",
  "activities",
  "lead_scores",
] as const;

export type RealtimeConnectionStatus = "connected" | "syncing" | "connecting";

/**
 * Mantém o Painel por Perfil sincronizado em tempo real via Supabase Realtime (postgres_changes),
 * filtrado por workspace_id e com debounce de 350ms para evitar rajadas de refetch.
 */
export function useDashboardRealtime(opts: {
  initialData: ProfileDashboardData;
  workspaceIds: string[];
  activeRole: DashboardRole;
  previewRole?: DashboardRole | null;
}) {
  const [data, setData] = useState<ProfileDashboardData>(opts.initialData);
  const [status, setStatus] = useState<RealtimeConnectionStatus>("connecting");
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(opts.initialData.generated_at);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pendingRef = useRef<boolean>(false);

  // Sincroniza estado se o Server Component entregar novos dados (ex.: troca de empresa ou preview)
  useEffect(() => {
    setData(opts.initialData);
    setLastSyncedAt(opts.initialData.generated_at);
  }, [opts.initialData]);

  const fetchLatest = useCallback(async () => {
    if (inFlightRef.current) {
      pendingRef.current = true;
      return;
    }
    inFlightRef.current = true;
    setStatus("syncing");
    try {
      const params = new URLSearchParams();
      if (opts.previewRole) params.set("previewRole", opts.previewRole);
      const res = await fetch(`/api/v1/dashboard/profile${params.toString() ? `?${params.toString()}` : ""}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { ok?: boolean; data?: ProfileDashboardData };
        if (json.ok && json.data) {
          setData(json.data);
          setLastSyncedAt(json.data.generated_at || new Date().toISOString());
        }
      }
    } catch {
      // Silencioso para não interromper o uso em oscilações momentâneas de rede
    } finally {
      inFlightRef.current = false;
      setStatus("connected");
      if (pendingRef.current) {
        pendingRef.current = false;
        void fetchLatest();
      }
    }
  }, [opts.previewRole]);

  const scheduleRefresh = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void fetchLatest();
    }, 350);
  }, [fetchLatest]);

  const workspaceKey = opts.workspaceIds.join(",");

  useEffect(() => {
    if (!workspaceKey) return;
    const supabase = createClient();
    const primaryWs = opts.workspaceIds[0];
    const channelName = `dashboard-rt-${opts.activeRole}-${primaryWs.slice(0, 8)}`;

    let channel = supabase.channel(channelName);
    const filter =
      opts.workspaceIds.length === 1 ? `workspace_id=eq.${primaryWs}` : undefined;

    for (const table of REALTIME_TABLES) {
      channel = channel.on(
        "postgres_changes",
        filter
          ? { event: "*", schema: "public", table, filter }
          : { event: "*", schema: "public", table },
        () => {
          scheduleRefresh();
        },
      );
    }

    channel.subscribe((subStatus) => {
      if (subStatus === "SUBSCRIBED") {
        setStatus("connected");
      } else if (subStatus === "CHANNEL_ERROR" || subStatus === "TIMED_OUT") {
        setStatus("connecting");
      }
    });

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        scheduleRefresh();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (timerRef.current) clearTimeout(timerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [workspaceKey, opts.activeRole, opts.workspaceIds, scheduleRefresh]);

  return {
    data,
    setData,
    status,
    lastSyncedAt,
    refreshNow: fetchLatest,
  };
}
