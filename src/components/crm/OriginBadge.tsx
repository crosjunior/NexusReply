"use client";

import { Globe, Upload, User } from "lucide-react";
import {
  CONTACT_ORIGIN_META,
  normalizeContactOrigin,
  resolveContactOrigin,
  type ContactOrigin,
} from "@/lib/crm/contact-origin";

export function OriginIcon({
  origin,
  className = "h-3 w-3",
}: {
  origin: ContactOrigin;
  className?: string;
}) {
  if (origin === "whatsapp") {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm5.79 14.12c-.24.68-1.41 1.3-1.95 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.03-1.31-5.01-4.37-5.16-4.57-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.05-2.52.27-.3.6-.38.8-.38h.58c.19 0 .44-.07.69.52.25.6.86 2.1.94 2.25.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.18.3.78 1.29 1.68 2.09 1.15 1.03 2.13 1.35 2.43 1.5.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.68-.15.28.1 1.76.83 2.06.98.3.15.5.22.58.35.07.12.07.72-.17 1.4z" />
      </svg>
    );
  }
  if (origin === "instagram") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
      </svg>
    );
  }
  if (origin === "import") return <Upload className={className} aria-hidden="true" />;
  if (origin === "site") return <Globe className={className} aria-hidden="true" />;
  return <User className={className} aria-hidden="true" />;
}

export function OriginBadge({
  origin,
  channel,
  source,
  igsid,
  phoneNumber,
  compact = false,
}: {
  origin?: string | null;
  channel?: string | null;
  source?: string | null;
  igsid?: string | null;
  phoneNumber?: string | null;
  compact?: boolean;
}) {
  const fromSource = normalizeContactOrigin(source);
  const resolved = fromSource ?? resolveContactOrigin({ origin, channel, igsid, phone_number: phoneNumber });
  const meta = CONTACT_ORIGIN_META[resolved];

  return (
    <span
      title={`Origem: ${meta.label}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
    >
      <OriginIcon origin={resolved} className="h-3 w-3 shrink-0" />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
