"use client";

import { useState } from "react";
import { HelpCircle } from "lucide-react";

interface MetricTooltipProps {
  label: string;
  description: string;
  formula?: string;
}

/**
 * Tooltip acessível "?" (WCAG 2.1 AA: hover + foco de teclado) para explicar
 * o significado e a fórmula de cada indicador.
 */
export function MetricTooltip({ label, description, formula }: MetricTooltipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center align-middle">
      <button
        type="button"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`Explicação: ${label}`}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-gray-400 transition hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-xl border border-gray-200 bg-navy-900 p-3 text-left text-[11px] font-normal leading-relaxed text-white shadow-xl"
        >
          <span className="block font-bold text-cyan-electric">{label}</span>
          <span className="mt-1 block text-white/90">{description}</span>
          {formula && (
            <span className="mt-1.5 block rounded bg-white/10 px-2 py-1 font-mono text-[10px] text-cyan-electric">
              {formula}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
