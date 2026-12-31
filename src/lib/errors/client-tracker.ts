"use client";

import {
  generateErrorProtocol,
  sanitizeForensicData,
  sanitizeLogText,
  shouldDispatchSupportEmail,
} from "./types";

const MAX_BREADCRUMBS = 25;
const MAX_PENDING_REPORTS = 10;

interface PendingReport {
  payload: Record<string, unknown>;
  correlationId: string;
}

const breadcrumbs: string[] = [];
const pendingReports: PendingReport[] = [];
let lastActionTrigger: string | null = null;
let flushing = false;

export function recordBreadcrumb(type: string, detail: string): void {
  const ts = new Date().toISOString().slice(11, 23);
  const safeDetail = sanitizeLogText(detail, 240).replace(/\s+/g, " ").trim();
  if (!safeDetail) return;
  breadcrumbs.push(`[${ts}] [${type}] ${safeDetail}`);
  if (breadcrumbs.length > MAX_BREADCRUMBS) {
    breadcrumbs.splice(0, breadcrumbs.length - MAX_BREADCRUMBS);
  }
  if (type === "click") {
    lastActionTrigger = safeDetail.slice(0, 160);
  }
}

export function getBreadcrumbs(): string[] {
  return [...breadcrumbs];
}

export function getLastActionTrigger(): string | null {
  return lastActionTrigger;
}

export function collectSanitizedScreenData(): Record<string, unknown> {
  if (typeof document === "undefined") return {};
  const raw: Record<string, unknown> = {};
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    "input, textarea, select",
  );
  let idx = 0;
  for (const el of Array.from(fields).slice(0, 40)) {
    const inputType = el instanceof HTMLInputElement ? (el.type || "").toLowerCase() : "";
    if (inputType === "hidden" || inputType === "file" || inputType === "submit" || inputType === "button") {
      continue;
    }
    const labelEl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    const rawKey =
      el.name ||
      el.id ||
      el.getAttribute("aria-label") ||
      labelEl?.textContent?.trim() ||
      el.getAttribute("placeholder") ||
      `field_${++idx}`;
    const key = rawKey.trim().slice(0, 80);

    if (inputType === "password") {
      raw[key] = "[REDACTED]";
    } else if (inputType === "checkbox" || inputType === "radio") {
      raw[key] = (el as HTMLInputElement).checked;
    } else {
      raw[key] = sanitizeLogText(el.value || "", 200);
    }
  }

  return (sanitizeForensicData(raw) as Record<string, unknown>) || {};
}

export interface ClientErrorReportInput {
  codigo?: string;
  correlationId?: string;
  feature: string;
  screen?: string;
  actionTrigger?: string | null;
  message: string;
  stack?: string | null;
  screenData?: Record<string, unknown>;
  logs?: string[];
  collections?: string[];
  bypassDedup?: boolean;
}

async function sendReportNow(item: PendingReport): Promise<boolean> {
  try {
    const res = await fetch("/api/errors/report", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-request-id": item.correlationId,
        "x-silent-error": "1",
      },
      body: JSON.stringify(item.payload),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function flushPendingClientReports(): Promise<void> {
  if (flushing || pendingReports.length === 0) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  flushing = true;
  try {
    while (pendingReports.length > 0) {
      const next = pendingReports[0];
      const ok = await sendReportNow(next);
      if (!ok) break;
      pendingReports.shift();
    }
  } finally {
    flushing = false;
  }
}

export async function reportClientError(input: ClientErrorReportInput): Promise<string> {
  const correlationId = input.correlationId || generateErrorProtocol();
  const screen =
    input.screen || (typeof window !== "undefined" ? window.location.pathname : "/");
  const codigo = input.codigo || "[UI:RUNTIME_ERR]";

  if (!input.bypassDedup) {
    const dedup = shouldDispatchSupportEmail(
      {
        feature: input.feature,
        screen,
        errorCode: codigo,
        topFrame: (input.stack || input.message || "").split("\n")[0] || codigo,
      },
      30_000,
    );
    if (!dedup.send) {
      return correlationId;
    }
  }

  const combinedLogs = [...getBreadcrumbs(), ...(input.logs || [])]
    .map((line) => sanitizeLogText(line, 300))
    .join("\n")
    .slice(0, 3900);

  const payload: Record<string, unknown> = {
    codigo,
    correlationId,
    feature: input.feature.slice(0, 120),
    screen: screen.slice(0, 300),
    actionTrigger: (input.actionTrigger ?? getLastActionTrigger() ?? "Ação do usuário").slice(0, 200),
    screenData: input.screenData ?? collectSanitizedScreenData(),
    collections: (input.collections || []).slice(0, 30),
    logs: combinedLogs || sanitizeLogText(input.message, 1000),
    stack: input.stack ? sanitizeLogText(input.stack, 3900) : null,
    message: sanitizeLogText(input.message, 900),
  };

  const entry: PendingReport = { payload, correlationId };

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (pendingReports.length < MAX_PENDING_REPORTS) {
      pendingReports.push(entry);
    }
    return correlationId;
  }

  const ok = await sendReportNow(entry);
  if (!ok && pendingReports.length < MAX_PENDING_REPORTS) {
    pendingReports.push(entry);
  }
  return correlationId;
}
