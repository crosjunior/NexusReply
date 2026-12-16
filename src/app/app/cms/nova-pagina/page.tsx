"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { defaultSections, TEMPLATE_URL, TEMPLATES, type TemplateKey } from "@/lib/cms-v2/layouts";
import { reloadMeta, setCurrent, toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { slugify, type FieldDef } from "@/lib/cms-v2/types";
import { FieldGrid } from "@/components/cms-v2/fields";
import { Btn, Card, cn, inputCls, Label, PageHeader } from "@/components/cms-v2/ui";

const F = (
  key: string,
  label: string,
  type: FieldDef["type"] = "text",
  extra: Partial<FieldDef> = {},
): FieldDef => ({ key, label, type, ...extra });

const CONTACT: FieldDef[] = [
  F("logo", "Logo (fundo escuro)", "image"),
  F("telefone", "Telefone", "text", { width: "half" }),
  F("whatsapp", "WhatsApp", "text", { width: "half" }),
  F("email", "E-mail", "text", { width: "half" }),
  F("instagram", "Instagram", "url", { width: "half" }),
  F("endereco", "Endereço", "text"),
  F("horarios", "Horários", "textarea"),
];

export default function NewSitePage() {
  const { sites } = useMeta();
  const router = useRouter();
  const cmsHref = useCmsHref();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [touched, setTouched] = useState(false);
  const [tpl, setTpl] = useState<TemplateKey>("visitantes");
  const [colors, setColors] = useState<[string, string]>(TEMPLATES.visitantes.colors);
  const [st, setSt] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);

  const s = touched ? slug : slugify(name);
  const taken = sites.some((x) => x.slug === s);

  const pick = (k: TemplateKey) => {
    setTpl(k);
    setColors(TEMPLATES[k].colors);
  };

  const create = async () => {
    if (!name.trim() || !s) return toast("Informe o nome do empreendimento.", "error");
    if (taken) return toast("Já existe uma página com este endereço.", "error");
    setBusy(true);
    try {
      await cmsApi.saveSite({
        slug: s,
        name: name.trim(),
        layout: tpl,
        url: TEMPLATE_URL(s),
        published: true,
        modules: TEMPLATES[tpl].modules,
        settings: {
          ...st,
          cor_primaria: colors[0],
          cor_destaque: colors[1],
          seo_title: name.trim(),
          aviso_ativo: false,
        },
      });
      await cmsApi.addSections(defaultSections(s, name.trim(), tpl));
      await reloadMeta();
      setCurrent(s);
      toast("Landing page criada");
      router.push(cmsHref(`/paginas/${s}`));
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Landing pages", to: "/" }, { label: "Nova" }]}
        title="Nova landing page"
        desc="Escolha um dos layouts, preencha os dados básicos e o CMS cria a página com as seções iniciais. Depois é só ajustar os textos e vincular lojas, eventos e demais conteúdos."
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="1. Empreendimento" className="xl:col-span-1">
          <div className="space-y-4">
            <div>
              <Label htmlFor="nn">Nome</Label>
              <input
                id="nn"
                className={inputCls}
                value={name}
                placeholder="Ex.: Novo Shopping"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="ns" hint="endereço da página">
                Identificador
              </Label>
              <input
                id="ns"
                className={inputCls}
                value={s}
                onChange={(e) => {
                  setTouched(true);
                  setSlug(slugify(e.target.value));
                }}
              />
              <p className={cn("mt-1.5 text-xs break-all", taken ? "text-error-500" : "text-gray-500")}>
                {taken
                  ? "Já existe uma página com este identificador."
                  : s
                  ? TEMPLATE_URL(s)
                  : "Gerado a partir do nome."}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="c1">Cor principal</Label>
                <input
                  id="c1"
                  type="color"
                  className="h-10 w-full cursor-pointer rounded-lg border border-gray-300 dark:border-gray-700"
                  value={colors[0]}
                  onChange={(e) => setColors([e.target.value, colors[1]])}
                />
              </div>
              <div>
                <Label htmlFor="c2">Cor de destaque</Label>
                <input
                  id="c2"
                  type="color"
                  className="h-10 w-full cursor-pointer rounded-lg border border-gray-300 dark:border-gray-700"
                  value={colors[1]}
                  onChange={(e) => setColors([colors[0], e.target.value])}
                />
              </div>
            </div>
          </div>
        </Card>

        <Card title="2. Layout" className="xl:col-span-2">
          <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Layout">
            {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => {
              const t = TEMPLATES[k];
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={tpl === k}
                  onClick={() => pick(k)}
                  className={cn(
                    "cursor-pointer rounded-2xl border p-3 text-start transition",
                    tpl === k
                      ? "border-brand-500 ring-2 ring-brand-500/30"
                      : "border-gray-200 hover:border-brand-300 dark:border-gray-800",
                  )}
                >
                  <span
                    className="mb-3 block overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800"
                    aria-hidden
                    style={{ background: t.swatch[0] }}
                  >
                    <span
                      className="block h-10"
                      style={{ background: `linear-gradient(120deg, ${t.swatch[1]}, ${t.swatch[1]}cc)` }}
                    />
                    <span className="flex gap-1.5 p-2">
                      {[0, 1, 2].map((i) => (
                        <span
                          key={i}
                          className="h-6 flex-1 rounded"
                          style={{ background: i === 1 ? t.swatch[2] : `${t.swatch[1]}33` }}
                        />
                      ))}
                    </span>
                  </span>
                  <b className="block text-sm text-gray-800 dark:text-white/90">{t.name}</b>
                  <span className="text-xs text-gray-500">Base: {t.base}</span>
                  <p className="mt-2 text-xs text-gray-500">{t.desc}</p>
                </button>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-gray-500">
            Seções iniciais: {TEMPLATES[tpl].sections.join(" · ")}. Você pode reordenar, ocultar, excluir e adicionar outras depois.
          </p>
        </Card>

        <Card title="3. Contato e identidade (opcional)" className="xl:col-span-3">
          <FieldGrid fields={CONTACT} data={st} onChange={(k, v) => setSt({ ...st, [k]: v })} />
          <div className="mt-6 flex justify-end gap-2">
            <Btn variant="outline" onClick={() => router.back()}>
              Cancelar
            </Btn>
            <Btn onClick={create} disabled={busy || !name.trim() || taken}>
              {busy ? "Criando…" : "Criar landing page"}
            </Btn>
          </div>
        </Card>
      </div>
    </>
  );
}
