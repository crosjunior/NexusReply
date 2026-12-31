"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import { FieldGrid } from "@/components/cms-v2/fields";
import { Btn, Card, cn, Empty, fmtDateTime, inputCls, Label, PageHeader, Spinner, Toggle } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "@/lib/cms-v2/datetime";
import { sitesFor, toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { STATUS_LABEL, type Item, type Status } from "@/lib/cms-v2/types";
import { parseStoreLpActive, slugifyStoreName } from "@/lib/portal/store-lp";

const toLocal = toLocalDateTimeInput;
const fromLocal = fromLocalDateTimeInput;

function ItemEditorInner() {
  const askConfirm = useConfirm();
  const params = useParams<{ key: string; id: string }>();
  const key = decodeURIComponent(params?.key || "");
  const id = decodeURIComponent(params?.id || "");
  const sp = useSearchParams();
  const router = useRouter();
  const cmsHref = useCmsHref();
  const { collections, sites: allSites, loaded, current } = useMeta();

  const sites = sitesFor(allSites, key);
  const col = collections.find((c) => c.key === key);
  const isNew = id === "novo";

  const blank = (): Item => {
    const qsSite = sp.get("site");
    return {
      id: "",
      collection: key,
      title: "",
      data: key === "lojas" ? { lp_ativa: false } : {},
      categories: [],
      sites:
        qsSite && qsSite !== "_none"
          ? [qsSite]
          : current
            ? [current]
            : sites.length === 1
              ? [sites[0].slug]
              : [],
      status: "published",
      featured: false,
      sort: 0,
      starts_at: null,
      ends_at: null,
    };
  };

  const [it, setIt] = useState<Item | null>(null);
  const [cats, setCats] = useState<Item[]>([]);
  const [stats, setStats] = useState<{ views: number; clicks: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loaded || !key) return;
    if (isNew) {
      setIt(blank());
    } else {
      cmsApi
        .item(id)
        .then(setIt)
        .catch((e) => {
          toast(e instanceof Error ? e.message : String(e), "error");
          setIt(null);
        });
    }
    if (key !== "categorias") {
      cmsApi
        .items("categorias")
        .then((l) => setCats(l.filter((c) => !c.data.grupo || c.data.grupo === key || c.data.grupo === "geral")))
        .catch(() => {});
    }
    if (key === "anuncios" && !isNew) {
      cmsApi
        .adStats()
        .then((r) => {
          const m = r.filter((x) => x.item_id === id);
          setStats({
            views: m.reduce((s, x) => s + (Number(x.views) || 0), 0),
            clicks: m.reduce((s, x) => s + (Number(x.clicks) || 0), 0),
          });
        })
        .catch(() => {});
    } else {
      setStats(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, key, loaded, current]);

  if (!loaded || (!it && !isNew)) return <Spinner />;
  if (!col) return <Empty>Coleção não encontrada.</Empty>;
  if (!it) return <Spinner />;

  const set = (p: Partial<Item>) => setIt({ ...it, ...p });
  const missing = col.fields
    .filter((f) => f.required && (it.data[f.key] === undefined || it.data[f.key] === ""))
    .map((f) => f.label);

  const save = async (after: "stay" | "new" | "list" = "stay") => {
    if (!it.title.trim()) return toast("Preencha o título.", "error");
    if (missing.length) return toast("Preencha: " + missing.join(", "), "error");
    setBusy(true);
    try {
      const { id: cur, created_at: _c, updated_at: _u, updated_by: _b, ...rest } = it;
      const saved = await cmsApi.saveItem(cur ? { id: cur, ...rest } : rest);
      toast("Salvo");
      if (after === "new") {
        setIt(blank());
        router.replace(cmsHref(`/c/${key}/novo`));
      } else if (after === "list") {
        router.push(cmsHref(`/c/${key}`));
      } else {
        setIt(saved);
        if (isNew) router.replace(cmsHref(`/c/${key}/${saved.id}`));
      }
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const duplicate = () => {
    setIt({ ...it, id: "", title: it.title + " (cópia)", status: "draft" });
    router.replace(cmsHref(`/c/${key}/novo`));
    toast("Cópia criada como rascunho. Salve para gravar.");
  };

  const del = async () => {
    const ok = await askConfirm({
      title: "Excluir item",
      description: `Excluir "${it.title}"? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    try {
      await cmsApi.deleteItems([it.id]);
      toast("Excluído");
      router.push(cmsHref(`/c/${key}`));
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  return (
    <>
      <PageHeader
        crumbs={[
          { label: "Conteúdo" },
          { label: col.name, to: `/c/${key}` },
          { label: isNew ? "Novo" : it.title },
        ]}
        title={isNew ? `Novo ${col.singular?.toLowerCase() || "item"}` : it.title}
        actions={
          <>
            {!isNew && (
              <Btn variant="ghost" onClick={duplicate}>
                Duplicar
              </Btn>
            )}
            {!isNew && (
              <Btn variant="ghost" onClick={del}>
                Excluir
              </Btn>
            )}
            <Btn variant="outline" onClick={() => save("new")} disabled={busy}>
              Salvar e criar outro
            </Btn>
            <Btn onClick={() => save("stay")} disabled={busy}>
              {busy ? "Salvando…" : "Salvar"}
            </Btn>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <div className="mb-5">
            <Label htmlFor="title" hint="*">
              {key === "faq" ? "Pergunta" : key === "lojas" ? "Nome" : "Título"}
            </Label>
            <input
              id="title"
              className={cn(inputCls, "text-base")}
              value={it.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          </div>
          <FieldGrid
            fields={col.fields}
            data={it.data}
            onChange={(k, v) => set({ data: { ...it.data, [k]: v } })}
            context={{ collectionKey: key, allSites, selectedSites: it.sites }}
          />
        </Card>

        <div className="space-y-6">
          <Card title="Publicação">
            <div className="space-y-4">
              <div>
                <Label htmlFor="st">{key === "lojas" ? "Status da loja no site" : "Status"}</Label>
                <select
                  id="st"
                  className={inputCls}
                  value={it.status}
                  onChange={(e) => set({ status: e.target.value as Status })}
                >
                  {Object.entries(STATUS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {key === "lojas"
                        ? k === "published"
                          ? "Ativa no site (Publicado)"
                          : k === "draft"
                            ? "Inativa / oculta no site (Rascunho)"
                            : "Arquivada"
                        : v}
                    </option>
                  ))}
                </select>
              </div>
              <Toggle
                checked={it.featured}
                onChange={(v) => set({ featured: v })}
                label="Item em destaque"
              />
              <div>
                <Label>Aparece nas páginas</Label>
                <div className="space-y-2">
                  {sites.map((s) => (
                    <label
                      key={s.slug}
                      className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"
                    >
                      <input
                        type="checkbox"
                        checked={it.sites.includes(s.slug)}
                        onChange={(e) =>
                          set({
                            sites: e.target.checked
                              ? [...it.sites, s.slug]
                              : it.sites.filter((x) => x !== s.slug),
                          })
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <Label htmlFor="sa" hint="opcional">
                  Exibir a partir de
                </Label>
                <input
                  id="sa"
                  type="datetime-local"
                  className={inputCls}
                  value={toLocal(it.starts_at)}
                  onChange={(e) => set({ starts_at: fromLocal(e.target.value) })}
                />
              </div>
              <div>
                <Label htmlFor="ea" hint="opcional">
                  Exibir até
                </Label>
                <input
                  id="ea"
                  type="datetime-local"
                  className={inputCls}
                  value={toLocal(it.ends_at)}
                  onChange={(e) => set({ ends_at: fromLocal(e.target.value) })}
                />
              </div>
              <div>
                <Label htmlFor="so" hint="menor aparece primeiro">
                  Ordem
                </Label>
                <input
                  id="so"
                  type="number"
                  className={inputCls}
                  value={it.sort}
                  onChange={(e) => set({ sort: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
          </Card>

          {key === "lojas" && !isNew && (
            <Card title="Landing Page & Portal do Lojista">
              <div className="space-y-3 text-xs text-gray-600 dark:text-gray-400">
                <p>
                  Status da Landing Page:{" "}
                  <strong className={parseStoreLpActive(it.data) ? "text-emerald-600" : "text-amber-600"}>
                    {parseStoreLpActive(it.data) ? "Ativa (card clicável)" : "Desativada (padrão)"}
                  </strong>
                </p>
                <p className="break-all">
                  URL:{" "}
                  {it.sites[0] || current || sites[0]?.slug ? (
                    <code>
                      /lp/{it.sites[0] || current || sites[0]?.slug}/lojas/
                      {typeof it.data?.slug === "string" && it.data.slug.trim()
                        ? it.data.slug.trim()
                        : slugifyStoreName(it.title)}
                    </code>
                  ) : (
                    <span className="text-amber-600">
                      Vincule esta loja a um empreendimento para gerar a URL pública.
                    </span>
                  )}
                </p>
                <Btn
                  size="sm"
                  variant="outline"
                  onClick={() => router.push(cmsHref(`/lojistas?store=${encodeURIComponent(it.id)}`))}
                >
                  🏪 Gerenciar LP, Ofertas e Login do Lojista
                </Btn>
              </div>
            </Card>
          )}

          {key !== "categorias" && (
            <Card title="Categorias">
              {cats.length === 0 ? (
                <p className="text-sm text-gray-500">
                  Nenhuma categoria para esta coleção. Crie em Conteúdo → Categorias.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {cats.map((c) => {
                    const on = it.categories.includes(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() =>
                          set({
                            categories: on
                              ? it.categories.filter((x) => x !== c.id)
                              : [...it.categories, c.id],
                          })
                        }
                        className={cn(
                          "cursor-pointer rounded-full px-3 py-1.5 text-sm ring-1 ring-inset",
                          on
                            ? "bg-brand-500 text-white ring-brand-500"
                            : "text-gray-700 ring-gray-300 dark:text-gray-300 dark:ring-gray-700",
                        )}
                      >
                        {c.data.icone ? c.data.icone + " " : ""}
                        {c.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {stats && (
            <Card title="Desempenho (30 dias)">
              <div className="grid grid-cols-3 text-center">
                <div>
                  <p className="text-xs text-gray-500">Visualizações</p>
                  <b className="text-xl text-gray-800 dark:text-white/90">{stats.views}</b>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Cliques</p>
                  <b className="text-xl text-gray-800 dark:text-white/90">{stats.clicks}</b>
                </div>
                <div>
                  <p className="text-xs text-gray-500">CTR</p>
                  <b className="text-xl text-gray-800 dark:text-white/90">
                    {stats.views ? ((stats.clicks / stats.views) * 100).toFixed(1) + "%" : "–"}
                  </b>
                </div>
              </div>
            </Card>
          )}

          {!isNew && (
            <p className="px-1 text-xs text-gray-500">
              Última alteração: {fmtDateTime(it.updated_at)}{" "}
              {it.updated_by ? "por " + it.updated_by : ""}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

export default function CmsItemEditorPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <ItemEditorInner />
    </Suspense>
  );
}
