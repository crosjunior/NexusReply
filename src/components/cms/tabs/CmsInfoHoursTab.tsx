"use client";

import { useState, useTransition } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { Feedback, Field } from "@/components/ui/Modal";
import { updateEmpreendimentoInfoAction } from "@/app/app/cms/actions";
import type { EmpreendimentoRow, HorarioEspecialItem, HorarioPadraoItem } from "@/lib/cms/types";

export function CmsInfoHoursTab({ unit }: { unit: EmpreendimentoRow }) {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [nome, setNome] = useState(unit.nome);
  const [slug, setSlug] = useState(unit.slug);
  const [tipo, setTipo] = useState(unit.tipo_negocio);
  const [apelidos, setApelidos] = useState((unit.apelidos_unidade ?? []).join(", "));
  const [endereco, setEndereco] = useState(unit.contatos?.endereco_completo || "");
  const [linkMapa, setLinkMapa] = useState(unit.contatos?.link_mapa || "");
  const [telefone, setTelefone] = useState(unit.contatos?.telefone || "");
  const [whatsapp, setWhatsapp] = useState(unit.contatos?.whatsapp || "");
  const [email, setEmail] = useState(unit.contatos?.email || "");
  const [sac, setSac] = useState(unit.contatos?.sac_ou_administracao || "");
  const [estacionamento, setEstacionamento] = useState(unit.estacionamento_e_acesso || "");
  const [servicos, setServicos] = useState((unit.servicos_e_facilidades ?? []).join(", "));

  const [horariosPadrao, setHorariosPadrao] = useState<HorarioPadraoItem[]>(
    unit.horarios_padrao?.length ? unit.horarios_padrao : [{ area: "Lojas", horarios: "" }],
  );
  const [horariosEspeciais, setHorariosEspeciais] = useState<HorarioEspecialItem[]>(
    unit.horarios_especiais ?? [],
  );

  const [fallbackCinema, setFallbackCinema] = useState(unit.links_fallback?.programacao_cinema || "");
  const [fallbackSite, setFallbackSite] = useState(unit.links_fallback?.site_oficial || "");
  const [fallbackLocacao, setFallbackLocacao] = useState(unit.links_fallback?.locacao || "");

  function addHorarioPadrao() {
    setHorariosPadrao((prev) => [...prev, { area: "", horarios: "" }]);
  }

  function addHorarioEspecial() {
    const today = new Date().toISOString().slice(0, 10);
    setHorariosEspeciais((prev) => [...prev, { data: today, motivo: "", horarios: "" }]);
  }

  function handleSave() {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateEmpreendimentoInfoAction(unit.id, {
        nome,
        slug,
        tipo_negocio: tipo,
        apelidos_unidade: apelidos.split(",").map((s) => s.trim()).filter(Boolean),
        contatos: {
          ...unit.contatos,
          endereco_completo: endereco || null,
          link_mapa: linkMapa || null,
          telefone: telefone || null,
          whatsapp: whatsapp || null,
          email: email || null,
          sac_ou_administracao: sac || null,
        },
        horarios_padrao: horariosPadrao.filter((h) => h.area.trim() || h.horarios.trim()),
        horarios_especiais: horariosEspeciais.filter((h) => h.data.trim() && h.horarios.trim()),
        estacionamento_e_acesso: estacionamento || null,
        servicos_e_facilidades: servicos.split(",").map((s) => s.trim()).filter(Boolean),
        links_fallback: {
          ...unit.links_fallback,
          programacao_cinema: fallbackCinema.trim() || null,
          site_oficial: fallbackSite.trim() || null,
          locacao: fallbackLocacao.trim() || null,
        },
      });
      setFeedback(
        res.ok
          ? { ok: true, text: "Informações, horários e links de fallback salvos com cache invalidado." }
          : { ok: false, text: res.error || "Erro ao salvar informações." },
      );
    });
  }

  return (
    <div className="space-y-6">
      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      <div className="card p-5 space-y-4">
        <h3 className="text-sm font-bold text-zinc-900">Identificação & Contatos Oficiais</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Nome da Unidade" required>
            <input className="input w-full text-xs" value={nome} onChange={(e) => setNome(e.target.value)} />
          </Field>
          <Field label="Slug">
            <input className="input w-full text-xs" value={slug} onChange={(e) => setSlug(e.target.value)} />
          </Field>
          <Field label="Tipo de Negócio">
            <input className="input w-full text-xs" value={tipo} onChange={(e) => setTipo(e.target.value)} />
          </Field>
          <Field label="Apelidos (separados por vírgula)">
            <input className="input w-full text-xs" value={apelidos} onChange={(e) => setApelidos(e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Endereço Completo">
            <input className="input w-full text-xs" value={endereco} onChange={(e) => setEndereco(e.target.value)} />
          </Field>
          <Field label="Link do Mapa (Google Maps)">
            <input className="input w-full text-xs" value={linkMapa} onChange={(e) => setLinkMapa(e.target.value)} />
          </Field>
          <Field label="WhatsApp Oficial">
            <input className="input w-full text-xs" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
          </Field>
          <Field label="Telefone">
            <input className="input w-full text-xs" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
          </Field>
          <Field label="E-mail">
            <input className="input w-full text-xs" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="SAC / Administração">
            <input className="input w-full text-xs" value={sac} onChange={(e) => setSac(e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Estacionamento e Acesso">
            <textarea
              rows={2}
              className="input w-full text-xs"
              value={estacionamento}
              onChange={(e) => setEstacionamento(e.target.value)}
            />
          </Field>
          <Field label="Serviços e Facilidades (separados por vírgula)">
            <textarea
              rows={2}
              className="input w-full text-xs"
              value={servicos}
              onChange={(e) => setServicos(e.target.value)}
              placeholder="Fraldário, Pet Friendly, Wi-Fi gratuito, Achados e Perdidos"
            />
          </Field>
        </div>
      </div>

      {/* Horários Padrão e Especiais */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-zinc-900">Horários Padrão</h3>
            <button type="button" onClick={addHorarioPadrao} className="btn-secondary text-xs">
              <Plus className="h-3.5 w-3.5" /> Área
            </button>
          </div>
          {horariosPadrao.map((h, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-center">
              <input
                className="input col-span-4 text-xs"
                placeholder="Área (ex: Lojas)"
                value={h.area}
                onChange={(e) =>
                  setHorariosPadrao((prev) => prev.map((x, idx) => (idx === i ? { ...x, area: e.target.value } : x)))
                }
              />
              <input
                className="input col-span-7 text-xs"
                placeholder="Seg a Sáb 10h-22h | Dom 13h-21h"
                value={h.horarios}
                onChange={(e) =>
                  setHorariosPadrao((prev) =>
                    prev.map((x, idx) => (idx === i ? { ...x, horarios: e.target.value } : x)),
                  )
                }
              />
              <button
                type="button"
                onClick={() => setHorariosPadrao((prev) => prev.filter((_, idx) => idx !== i))}
                className="btn-danger col-span-1 p-1.5"
                aria-label="Remover"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-zinc-900">Horários Especiais / Feriados</h3>
            <button type="button" onClick={addHorarioEspecial} className="btn-secondary text-xs">
              <Plus className="h-3.5 w-3.5" /> Horário Especial / Feriado
            </button>
          </div>
          {horariosEspeciais.length === 0 ? (
            <p className="text-xs text-zinc-400">
              Nenhum horário especial cadastrado. Quando houver uma data especial, o agente prioriza automaticamente sobre o padrão.
            </p>
          ) : (
            horariosEspeciais.map((h, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="date"
                  className="input col-span-3 text-xs"
                  value={h.data}
                  onChange={(e) =>
                    setHorariosEspeciais((prev) =>
                      prev.map((x, idx) => (idx === i ? { ...x, data: e.target.value } : x)),
                    )
                  }
                />
                <input
                  className="input col-span-4 text-xs"
                  placeholder="Motivo (ex: Natal)"
                  value={h.motivo}
                  onChange={(e) =>
                    setHorariosEspeciais((prev) =>
                      prev.map((x, idx) => (idx === i ? { ...x, motivo: e.target.value } : x)),
                    )
                  }
                />
                <input
                  className="input col-span-4 text-xs"
                  placeholder="10h às 18h"
                  value={h.horarios}
                  onChange={(e) =>
                    setHorariosEspeciais((prev) =>
                      prev.map((x, idx) => (idx === i ? { ...x, horarios: e.target.value } : x)),
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() => setHorariosEspeciais((prev) => prev.filter((_, idx) => idx !== i))}
                  className="btn-danger col-span-1 p-1.5"
                  aria-label="Remover"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Links de Fallback */}
      <div className="card p-5 space-y-3">
        <h3 className="text-sm font-bold text-zinc-900">Links de Fallback Oficiais</h3>
        <p className="text-xs text-zinc-500">
          Utilizados automaticamente (com UTM e rastreamento) pelo agente e pela LP quando a programação dinâmica estiver vazia ou expirada.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Fallback Programação / Cinema">
            <input
              className="input w-full text-xs"
              placeholder="https://..."
              value={fallbackCinema}
              onChange={(e) => setFallbackCinema(e.target.value)}
            />
          </Field>
          <Field label="Site Oficial da Unidade">
            <input
              className="input w-full text-xs"
              placeholder="https://..."
              value={fallbackSite}
              onChange={(e) => setFallbackSite(e.target.value)}
            />
          </Field>
          <Field label="Link Comercial / Locação">
            <input
              className="input w-full text-xs"
              placeholder="https://..."
              value={fallbackLocacao}
              onChange={(e) => setFallbackLocacao(e.target.value)}
            />
          </Field>
        </div>
      </div>

      <div className="flex justify-end">
        <button type="button" disabled={pending} onClick={handleSave} className="btn-primary text-xs">
          <Save className="h-3.5 w-3.5" /> {pending ? "Salvando..." : "Salvar Informações & Horários"}
        </button>
      </div>
    </div>
  );
}
