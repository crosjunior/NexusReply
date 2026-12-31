import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { tick } from "@/lib/runtime/worker";
import { dispatchStandaloneSupportEmail, reportSystemErrorAsync } from "@/lib/errors/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  try {
    const result = await tick(45_000, { workerId: "cron" });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack : undefined;
    console.error("[api/cron/tick] falha no ciclo do worker:", msg);
    const fallbackWs = process.env.DEFAULT_ERROR_WORKSPACE_ID?.trim();
    if (fallbackWs) {
      reportSystemErrorAsync({
        workspaceId: fallbackWs,
        codigo: "[CRON:TICK_ERR]",
        descricao: `Falha no ciclo do cron/worker: ${msg.slice(0, 220)}`,
        origem: "/api/cron/tick",
        canal: "api",
        severidade: "critical",
        forensic: {
          feature: "cron.tick",
          screen: "/api/cron/tick",
          actionTrigger: "Execução agendada do worker",
          collections: ["jobs", "events", "conversations", "messages"],
          logs: msg,
          stack: stack ?? null,
        },
      });
    } else {
      void dispatchStandaloneSupportEmail({
        codigo: "[CRON:TICK_ERR]",
        descricao: `Falha no ciclo do cron/worker: ${msg.slice(0, 220)}`,
        origem: "/api/cron/tick",
        canal: "api",
        severidade: "critical",
        forensic: {
          feature: "cron.tick",
          screen: "/api/cron/tick",
          actionTrigger: "Execução agendada do worker",
          collections: ["jobs", "events", "conversations", "messages"],
          logs: msg,
          stack: stack ?? null,
        },
      }).catch((alertErr) => {
        console.warn("[api/cron/tick] falha ao enviar alerta standalone:", alertErr);
      });
    }
    return NextResponse.json(
      { ok: false, error: "Instabilidade temporária ao processar fila." },
      { status: 500 },
    );
  }
}

// Vercel Cron usa GET; pg_net (Supabase) usa POST
export const GET = handle;
export const POST = handle;
