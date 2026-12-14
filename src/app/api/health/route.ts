import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function staleThresholdSeconds(): number {
  const parsed = Number(process.env.WORKER_HEARTBEAT_STALE_SECONDS);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 120;
}

/** Healthcheck para Docker/Caddy/monitoramento: app + banco + profundidade da fila + heartbeat do worker. */
export async function GET() {
  const started = Date.now();
  try {
    const db = admin();
    const [jobs, failedEvents] = await Promise.all([
      db.from("jobs").select("id", { count: "exact", head: true }).eq("status", "queued").lte("run_at", new Date().toISOString()),
      db.from("webhook_events").select("id", { count: "exact", head: true }).eq("status", "failed"),
    ]);
    if (jobs.error) throw jobs.error;

    // Heartbeat do worker é consultado de forma isolada: nunca muda `ok` nem o HTTP status 200.
    let worker_ok: boolean | null = null;
    let worker_last_tick_at: string | null = null;
    let worker_age_s: number | null = null;

    try {
      const hb = await db
        .from("worker_heartbeats")
        .select("worker_id, last_tick_at")
        .order("last_tick_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!hb.error) {
        if (hb.data?.last_tick_at) {
          const ts = new Date(String(hb.data.last_tick_at)).getTime();
          if (Number.isFinite(ts)) {
            const ageS = Math.max(0, Math.round((Date.now() - ts) / 1000));
            worker_last_tick_at = String(hb.data.last_tick_at);
            worker_age_s = ageS;
            worker_ok = ageS <= staleThresholdSeconds();
          }
        } else {
          worker_ok = false;
        }
      }
    } catch {
      worker_ok = null;
      worker_last_tick_at = null;
      worker_age_s = null;
    }

    return NextResponse.json({
      ok: true,
      db_ms: Date.now() - started,
      jobs_due: jobs.count ?? 0,
      webhook_failed: failedEvents.count ?? 0,
      worker_ok,
      worker_last_tick_at,
      worker_age_s,
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 503 });
  }
}
