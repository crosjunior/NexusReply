"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Globe, Save } from "lucide-react";
import { savePlatformBrandAction } from "@/app/app/admin/actions";
import { NexusCRMLogo } from "@/components/brand/NexusCRMLogo";

export function PlatformBrandCard({
  initialAppName,
  initialLogoUrl,
}: {
  initialAppName: string;
  initialLogoUrl: string | null;
}) {
  const router = useRouter();
  const [appName, setAppName] = useState(initialAppName);
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl || "");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function save() {
    setMsg(null);
    start(async () => {
      const res = await savePlatformBrandAction({ appName, logoUrl });
      if (!res.ok) {
        setMsg({ ok: false, text: res.error || "Não foi possível salvar." });
        return;
      }
      setMsg({ ok: true, text: "Marca global da plataforma atualizada." });
      router.refresh();
    });
  }

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <Globe className="h-4 w-4 text-brand-600" />
            Identidade Global da Aplicação (Admin Global)
          </h2>
          <p className="text-xs text-zinc-500">
            Define o nome e o logotipo exibidos no topo esquerdo acima do menu lateral para toda a plataforma.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Nome da Aplicação</label>
          <input
            className="input text-sm"
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            placeholder="NexusCRM"
          />
        </div>
        <div>
          <label className="label">URL do Logotipo Global</label>
          <input
            className="input text-sm"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://..."
          />
        </div>
      </div>

      {!logoUrl.trim() && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-4 py-3">
            <NexusCRMLogo variant="horizontal" tone="light" className="h-7 w-auto" />
            <span className="text-[11px] font-medium text-gray-500">Prévia em fundo claro</span>
          </div>
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-navy-800 bg-navy-900 px-4 py-3">
            <NexusCRMLogo variant="horizontal" tone="dark" className="h-7 w-auto" />
            <span className="text-[11px] font-medium text-slate-300">Prévia em fundo escuro</span>
          </div>
        </div>
      )}

      {msg && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            msg.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {msg.text}
        </div>
      )}

      <button type="button" onClick={save} disabled={pending} className="btn-primary text-xs">
        <Save className="h-3.5 w-3.5" /> Salvar Identidade Global
      </button>
    </div>
  );
}
