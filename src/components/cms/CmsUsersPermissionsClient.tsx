"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Save, ShieldCheck } from "lucide-react";
import { Feedback } from "@/components/ui/Modal";
import { saveCmsMemberPermissionAction } from "@/app/app/cms/actions";
import type { CmsPapel } from "@/lib/cms/types";

export interface CmsMemberRow {
  user_id: string;
  display_name: string | null;
  email: string | null;
  access_profile: string | null;
  cms_papel: CmsPapel | null;
  empreendimentos_permitidos: string[];
}

export function CmsUsersPermissionsClient({
  members,
  units,
}: {
  members: CmsMemberRow[];
  units: Array<{ id: string; nome: string }>;
}) {
  const [rows, setRows] = useState(
    members.map((m) => ({
      ...m,
      papel: (m.cms_papel ?? (m.access_profile === "administrador" ? "admin_geral" : "editor_conteudo")) as CmsPapel,
      permitidos: m.empreendimentos_permitidos ?? [],
    })),
  );
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  function toggleUnit(userId: string, unitId: string) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.user_id !== userId) return r;
        const exists = r.permitidos.includes(unitId);
        return {
          ...r,
          permitidos: exists ? r.permitidos.filter((id) => id !== unitId) : [...r.permitidos, unitId],
        };
      }),
    );
  }

  function handleSave(row: (typeof rows)[number]) {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveCmsMemberPermissionAction({
        userId: row.user_id,
        cmsPapel: row.papel,
        empreendimentosPermitidos: row.permitidos,
      });
      setFeedback(
        res.ok
          ? { ok: true, text: `Permissões de ${row.display_name || row.email || row.user_id} salvas.` }
          : { ok: false, text: res.error || "Erro ao salvar permissões." },
      );
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <Link href="/app/cms" className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800">
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Empreendimentos
        </Link>
      </div>

      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      <div className="card overflow-hidden">
        <div className="border-b border-zinc-100 bg-zinc-50/70 px-5 py-3 flex items-center gap-2 text-xs font-semibold text-zinc-700">
          <ShieldCheck className="h-4 w-4 text-brand-600" />
          Governança por Empreendimento (validada no backend em todas as rotas do CMS)
        </div>
        <div className="divide-y divide-zinc-100">
          {rows.map((r) => (
            <div key={r.user_id} className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900">{r.display_name || r.email || r.user_id}</p>
                <p className="text-xs text-zinc-500">{r.email || "Sem e-mail"}</p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <select
                  value={r.papel}
                  onChange={(e) => {
                    const val = e.target.value as CmsPapel;
                    setRows((prev) => prev.map((x) => (x.user_id === r.user_id ? { ...x, papel: val } : x)));
                  }}
                  className="input text-xs"
                >
                  <option value="admin_geral">Admin Geral (todas as unidades)</option>
                  <option value="gestor_unidade">Gestor da Unidade</option>
                  <option value="editor_conteudo">Editor de Conteúdo</option>
                </select>

                {r.papel === "admin_geral" ? (
                  <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                    Acesso total a todas as unidades
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {units.map((u) => (
                      <label
                        key={u.id}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
                      >
                        <input
                          type="checkbox"
                          checked={r.permitidos.includes(u.id)}
                          onChange={() => toggleUnit(r.user_id, u.id)}
                        />
                        {u.nome}
                      </label>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={pending}
                  onClick={() => handleSave(r)}
                  className="btn-primary text-xs shrink-0"
                >
                  <Save className="h-3.5 w-3.5" /> Salvar
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
