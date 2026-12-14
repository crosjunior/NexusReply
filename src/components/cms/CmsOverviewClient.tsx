"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ExternalLink,
  Plus,
  Shield,
  Sparkles,
  UploadCloud,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Feedback, Field, Modal } from "@/components/ui/Modal";
import {
  createEmpreendimentoAction,
  importCmsJsonPayloadAction,
} from "@/app/app/cms/actions";
import type { EmpreendimentoRow } from "@/lib/cms/types";

export function CmsOverviewClient({
  units,
  isAdminGeral,
  migrationReady,
}: {
  units: Array<
    EmpreendimentoRow & {
      diretorioCount: number;
      eventosCount: number;
      bannersCount: number;
      cliques30d: number;
    }
  >;
  isAdminGeral: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [tipo, setTipo] = useState("unidade");
  const [apelidos, setApelidos] = useState("");
  const [jsonRaw, setJsonRaw] = useState("");

  function handleCreate() {
    setFeedback(null);
    startTransition(async () => {
      const res = await createEmpreendimentoAction({
        nome,
        slug: slug || undefined,
        tipo_negocio: tipo,
        apelidos_unidade: apelidos
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setCreateOpen(false);
      setNome("");
      setSlug("");
      setApelidos("");
      router.push(`/app/cms/${res.id}`);
    });
  }

  function handleImport() {
    setFeedback(null);
    startTransition(async () => {
      const res = await importCmsJsonPayloadAction({ jsonRaw });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setImportOpen(false);
      setJsonRaw("");
      router.push(`/app/cms/${res.empreendimentoId}`);
    });
  }

  return (
    <div className="space-y-6">
      {!migrationReady && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Atenção:</strong> A migration SQL <code>0017_cms_plataforma_unificada.sql</code> ainda não foi executada no banco de dados de produção. As telas ficam prontas localmente e passarão a gravar dados assim que a migration for aplicada.
        </div>
      )}

      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-zinc-500">
          {units.length} empreendimento(s) visível(is) para o seu perfil.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdminGeral && (
            <>
              <Link href="/app/cms/usuarios" className="btn-secondary text-xs">
                <Shield className="h-3.5 w-3.5" /> Usuários & Permissões
              </Link>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="btn-secondary text-xs"
              >
                <UploadCloud className="h-3.5 w-3.5" /> Importar JSON (Carga Inicial)
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="btn-primary text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Novo Empreendimento
              </button>
            </>
          )}
        </div>
      </div>

      {units.length === 0 ? (
        <div className="card border-dashed p-12 text-center">
          <Building2 className="mx-auto h-10 w-10 text-zinc-300" />
          <h3 className="mt-3 text-base font-semibold text-zinc-900">Nenhum empreendimento cadastrado</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Cadastre suas unidades de negócio para conectar Landing Pages e Agentes na mesma fonte de dados.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
          {units.map((u) => (
            <div key={u.id} className="card flex flex-col justify-between p-5 transition hover:border-brand-300">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-zinc-900">{u.nome}</h3>
                      {u.ativo ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Ativo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500">
                          <XCircle className="h-3 w-3" /> Inativo
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Slug: <code>{u.slug}</code> • Tipo: {u.tipo_negocio} • Cache v{u.cache_version}
                    </p>
                  </div>
                </div>

                {u.apelidos_unidade.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {u.apelidos_unidade.map((a) => (
                      <span key={a} className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600">
                        {a}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-4 gap-2 rounded-xl bg-zinc-50 p-3 text-center">
                  <div>
                    <div className="text-sm font-bold text-zinc-900">{u.bannersCount}</div>
                    <div className="text-[10px] text-zinc-500">Banners</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-zinc-900">{u.diretorioCount}</div>
                    <div className="text-[10px] text-zinc-500">Diretório</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-zinc-900">{u.eventosCount}</div>
                    <div className="text-[10px] text-zinc-500">Eventos</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-brand-700">{u.cliques30d}</div>
                    <div className="text-[10px] text-zinc-500">Cliques 30d</div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
                <a
                  href={`/lp/${u.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
                >
                  Abrir LP Dinâmica <ExternalLink className="h-3 w-3" />
                </a>
                <Link href={`/app/cms/${u.id}`} className="btn-primary text-xs">
                  <Sparkles className="h-3.5 w-3.5" /> Gerenciar CMS
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Novo Empreendimento"
        subtitle="Crie a unidade para gerenciar LP, Diretório, Agenda e Agente IA na mesma base."
        footer={
          <>
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-ghost text-xs">
              Cancelar
            </button>
            <button type="button" disabled={pending || !nome.trim()} onClick={handleCreate} className="btn-primary text-xs">
              {pending ? "Criando..." : "Criar Empreendimento"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Nome da Unidade" required>
            <input
              className="input w-full text-sm"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Unidade Centro"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Slug (URL da LP)" hint="Opcional — gerado automaticamente se vazio.">
              <input
                className="input w-full text-sm"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="unidade-centro"
              />
            </Field>
            <Field label="Tipo de Negócio">
              <select className="input w-full text-sm" value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="unidade">Unidade / Empresa</option>
                <option value="shopping">Shopping Center</option>
                <option value="predio_comercial">Prédio / Condomínio Comercial</option>
                <option value="clinica">Clínica / Saúde</option>
                <option value="clube">Clube / Lazer</option>
                <option value="outro">Outro</option>
              </select>
            </Field>
          </div>
          <Field label="Apelidos de Busca (separados por vírgula)" hint="Ex.: centro, matriz, unidade principal">
            <input
              className="input w-full text-sm"
              value={apelidos}
              onChange={(e) => setApelidos(e.target.value)}
              placeholder="centro, matriz"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importar JSON — Carga Inicial de Empreendimento"
        subtitle="Cole o JSON gerado pelo Prompt de Carga Inicial para criar a unidade e suas coleções."
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setImportOpen(false)} className="btn-ghost text-xs">
              Cancelar
            </button>
            <button type="button" disabled={pending || !jsonRaw.trim()} onClick={handleImport} className="btn-primary text-xs">
              {pending ? "Importando..." : "Importar JSON"}
            </button>
          </>
        }
      >
        <Field label="Payload JSON (Schema Unificado)">
          <textarea
            rows={14}
            className="input w-full font-mono text-xs"
            value={jsonRaw}
            onChange={(e) => setJsonRaw(e.target.value)}
            placeholder='{"empreendimento":{"nome":"..."}, "diretorio_itens":[...], "agenda_eventos":[...]}'
          />
        </Field>
      </Modal>
    </div>
  );
}
