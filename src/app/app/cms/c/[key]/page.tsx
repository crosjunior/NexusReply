"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import { BrandLogoThumb } from "@/components/cms-v2/BrandLogoThumb";
import { Badge, Btn, Card, cn, Empty, fmtDate, inputCls, PageHeader, Spinner } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { setCurrent, sitesFor, toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { STATUS_LABEL, type Item, type Status } from "@/lib/cms-v2/types";
import { parseStoreLpActive } from "@/lib/portal/store-lp";

const PAGE = 50;
const subtitle = (i: Item) =>
  [
    i.data.tipo && i.data.numero ? `${i.data.tipo} ${i.data.numero}` : i.data.numero,
    i.data.piso,
    i.data.segmento,
    i.data.data_inicio && fmtDate(i.data.data_inicio),
    i.data.periodo,
    i.data.posicao,
    i.data.local,
  ]
    .filter(Boolean)
    .join(" · ");

function CollectionListInner() {
  const askConfirm = useConfirm();
  const params = useParams<{ key: string }>();
  const key = decodeURIComponent(params?.key || "");
  const pathname = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const cmsHref = useCmsHref();
  const { collections, sites: allSites, loaded, current } = useMeta();

  const sites = sitesFor(allSites, key);
  const col = collections.find((c) => c.key === key);
  const [items, setItems] = useState<Item[] | null>(null);
  const [cats, setCats] = useState<Item[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);

  const q = sp.get("q") || "";
  // Quando um empreendimento está selecionado no seletor global do topo (`current`),
  // ele trava e filtra estritamente a listagem para exibir APENAS itens desse empreendimento.
  const site = current ? current : sp.get("site") || "";
  const status = sp.get("status") || "";
  const cat = sp.get("cat") || "";
  const activeSiteObj = allSites.find((s) => s.slug === current) || null;

  useEffect(() => {
    setPage(0);
    setSel(new Set());
    if (current && sp.get("site") !== current) {
      const n = new URLSearchParams(sp.toString());
      n.set("site", current);
      router.replace(`${pathname}?${n.toString()}`, { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const setF = (k: string, v: string) => {
    if (k === "site") {
      // Mantém o seletor global do topo sincronizado quando o usuário altera o filtro de página
      if (v && v !== "_none") {
        setCurrent(v);
      } else if (!v) {
        setCurrent("");
      }
    }
    const n = new URLSearchParams(sp.toString());
    if (v || k === "site") n.set(k, v);
    else n.delete(k);
    const qs = n.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setPage(0);
  };

  const load = () =>
    cmsApi
      .items(key)
      .then(setItems)
      .catch((e) => {
        toast(e instanceof Error ? e.message : String(e), "error");
        setItems([]);
      });

  useEffect(() => {
    if (!key) return;
    setItems(null);
    setSel(new Set());
    setPage(0);
    load();
    cmsApi.items("categorias").then(setCats).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const catName = useMemo(() => Object.fromEntries(cats.map((c) => [c.id, c.title])), [cats]);
  const usedCats = useMemo(
    () => cats.filter((c) => items?.some((i) => i.categories.includes(c.id))),
    [cats, items],
  );

  const list = useMemo(() => {
    if (!items) return [];
    const t = q
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return items.filter(
      (i) =>
        (!site || (site === "_none" ? i.sites.length === 0 : i.sites.includes(site))) &&
        (!status || i.status === status) &&
        (!cat || i.categories.includes(cat)) &&
        (!t ||
          (i.title + " " + subtitle(i))
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .includes(t)),
    );
  }, [items, q, site, status, cat]);

  if (!loaded || !items) return <Spinner />;
  if (!col) return <Empty>Coleção não encontrada.</Empty>;

  const view = list.slice(page * PAGE, page * PAGE + PAGE);
  const all = view.length > 0 && view.every((i) => sel.has(i.id));

  const bulk = async (patch: (i: Item) => Partial<Item> | null, msg: string) => {
    const targets = items.filter((i) => sel.has(i.id));
    try {
      await Promise.all(
        targets.map((i) => {
          const p = patch(i);
          return p ? cmsApi.saveItem({ id: i.id, collection: i.collection, title: i.title, ...p }) : null;
        }),
      );
      toast(msg);
      setSel(new Set());
      load();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  const toggleSite = async (i: Item, s: string) => {
    const sites2 = i.sites.includes(s) ? i.sites.filter((x) => x !== s) : [...i.sites, s];
    setItems(items.map((x) => (x.id === i.id ? { ...x, sites: sites2 } : x)));
    try {
      await cmsApi.saveItem({ id: i.id, collection: i.collection, title: i.title, sites: sites2 });
    } catch (e: any) {
      toast(e?.message || String(e), "error");
      load();
    }
  };

  const toggleStoreActive = async (i: Item) => {
    const nextStatus: Status = i.status === "published" ? "draft" : "published";
    setItems(items.map((x) => (x.id === i.id ? { ...x, status: nextStatus } : x)));
    try {
      await cmsApi.saveItem({
        id: i.id,
        collection: i.collection,
        title: i.title,
        sites: i.sites,
        status: nextStatus,
      });
      toast(nextStatus === "published" ? `Loja "${i.title}" ativada no site.` : `Loja "${i.title}" desativada no site.`);
    } catch (e: any) {
      toast(e?.message || String(e), "error");
      load();
    }
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Conteúdo" }, { label: col.name }]}
        title={
          <>
            {col.icon} {col.name}
          </>
        }
        desc={col.description}
        actions={
          <>
            {key === "lojas" && (
              <Btn variant="outline" onClick={() => router.push(cmsHref("/lojistas"))}>
                🏪 Landing Pages &amp; Lojistas
              </Btn>
            )}
            <Btn
              onClick={() =>
                router.push(cmsHref(`/c/${key}/novo${site && site !== "_none" ? `?site=${encodeURIComponent(site)}` : ""}`))
              }
            >
              ＋ Novo {col.singular?.toLowerCase() || "item"}
            </Btn>
          </>
        }
      />

      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <input
            className={inputCls}
            type="search"
            placeholder="Buscar por nome, número, segmento…"
            value={q}
            onChange={(e) => setF("q", e.target.value)}
            aria-label="Buscar"
          />
          <select
            className={inputCls}
            value={site}
            onChange={(e) => setF("site", e.target.value)}
            aria-label="Filtrar por empreendimento"
            disabled={Boolean(current)}
            title={
              activeSiteObj
                ? `Filtrado pelo empreendimento ativo no topo: ${activeSiteObj.name}`
                : "Filtrar por página"
            }
          >
            {!current && <option value="">Todas as páginas</option>}
            {(current && !sites.some((s) => s.slug === current) && activeSiteObj
              ? [activeSiteObj, ...sites]
              : sites
            ).map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
            {!current && <option value="_none">Sem página</option>}
          </select>
          <select
            className={inputCls}
            value={status}
            onChange={(e) => setF("status", e.target.value)}
            aria-label="Filtrar por status"
          >
            <option value="">Todos os status</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            className={inputCls}
            value={cat}
            onChange={(e) => setF("cat", e.target.value)}
            aria-label="Filtrar por categoria"
            disabled={!usedCats.length}
          >
            <option value="">{usedCats.length ? "Todas as categorias" : "Sem categorias"}</option>
            {usedCats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>

        {sel.size > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-sm dark:bg-brand-500/10">
            <b className="me-2 text-brand-600 dark:text-brand-400">{sel.size} selecionado(s)</b>
            <Btn size="sm" variant="outline" onClick={() => bulk(() => ({ status: "published" }), "Itens publicados")}>
              Publicar
            </Btn>
            <Btn
              size="sm"
              variant="outline"
              onClick={() => bulk(() => ({ status: "draft" }), "Itens movidos para rascunho")}
            >
              Rascunho
            </Btn>
            {sites.map((s) => (
              <span key={s.slug} className="flex gap-1">
                <Btn
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    bulk(
                      (i) => (i.sites.includes(s.slug) ? null : { sites: [...i.sites, s.slug] }),
                      `Adicionados a ${s.name}`,
                    )
                  }
                >
                  ＋ {s.name}
                </Btn>
                <Btn
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    bulk(
                      (i) => ({ sites: i.sites.filter((x) => x !== s.slug) }),
                      `Removidos de ${s.name}`,
                    )
                  }
                  title={`Tirar de ${s.name}`}
                >
                  －
                </Btn>
              </span>
            ))}
            <Btn
              size="sm"
              variant="danger"
              onClick={async () => {
                const ok = await askConfirm({
                  title: "Excluir itens selecionados",
                  description: `Excluir ${sel.size} item(ns)? Esta ação não pode ser desfeita.`,
                  confirmLabel: "Excluir",
                  danger: true,
                });
                if (ok) {
                  cmsApi
                    .deleteItems([...sel])
                    .then(() => {
                      toast("Itens excluídos");
                      setSel(new Set());
                      load();
                    })
                    .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"));
                }
              }}
            >
              Excluir
            </Btn>
          </div>
        )}

        {list.length === 0 ? (
          <Empty>Nenhum item encontrado com esses filtros.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-gray-500 dark:border-gray-800">
                  <th className="w-10 py-3 text-start">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos"
                      checked={all}
                      onChange={() => {
                        const n = new Set(sel);
                        view.forEach((i) => (all ? n.delete(i.id) : n.add(i.id)));
                        setSel(n);
                      }}
                    />
                  </th>
                  <th className="py-3 text-start font-medium">{col.singular || "Item"}</th>
                  <th className="py-3 text-start font-medium">Aparece em</th>
                  <th className="py-3 text-start font-medium">Status</th>
                  <th className="py-3 text-end font-medium">Ordem</th>
                </tr>
              </thead>
              <tbody>
                {view.map((i) => (
                  <tr
                    key={i.id}
                    className="border-b border-gray-100 align-middle last:border-0 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/[0.02]"
                  >
                    <td className="py-3">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${i.title}`}
                        checked={sel.has(i.id)}
                        onChange={() => {
                          const n = new Set(sel);
                          if (n.has(i.id)) n.delete(i.id);
                          else n.add(i.id);
                          setSel(n);
                        }}
                      />
                    </td>
                    <td className="py-3">
                      <Link href={cmsHref(`/c/${key}/${i.id}`)} className="flex items-center gap-3">
                        <BrandLogoThumb
                          item={i}
                          siteSlug={site || current}
                          fallback={i.data.icone || col.icon}
                        />
                        <span className="min-w-0">
                          <b className="block truncate font-medium text-gray-800 hover:text-brand-500 dark:text-white/90">
                            {i.featured && "★ "}
                            {i.title}
                          </b>
                          <span className="block truncate text-xs text-gray-500">
                            {[subtitle(i), ...i.categories.map((c) => catName[c]).filter(Boolean)]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1">
                        {sites.map((s) => (
                          <button
                            key={s.slug}
                            type="button"
                            onClick={() => toggleSite(i, s.slug)}
                            title={i.sites.includes(s.slug) ? `Tirar de ${s.name}` : `Mostrar em ${s.name}`}
                            className={cn(
                              "cursor-pointer rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset transition",
                              i.sites.includes(s.slug)
                                ? "bg-blue-light-50 text-blue-light-600 ring-blue-light-200 dark:bg-blue-light-500/15 dark:text-blue-light-400 dark:ring-transparent"
                                : "text-gray-400 ring-gray-200 hover:text-gray-600 dark:ring-gray-700",
                            )}
                          >
                            {s.name}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {key === "lojas" ? (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleStoreActive(i)}
                              title={
                                i.status === "published"
                                  ? "Clique para desativar e ocultar a loja na página de lojas"
                                  : "Clique para ativar e exibir a loja na página de lojas"
                              }
                              className={cn(
                                "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold transition",
                                i.status === "published"
                                  ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300",
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full",
                                  i.status === "published" ? "bg-emerald-500" : "bg-amber-500",
                                )}
                              />
                              {i.status === "published" ? "Ativa" : "Inativa"}
                            </button>
                            <Link
                              href={cmsHref(`/lojistas?store=${encodeURIComponent(i.id)}`)}
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[11px] font-semibold transition",
                                parseStoreLpActive(i.data)
                                  ? "bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-500/15 dark:text-brand-300"
                                  : "bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-400",
                              )}
                              title="Gerenciar Landing Page e acesso do lojista"
                            >
                              {parseStoreLpActive(i.data) ? "LP Ativa" : "LP Off"}
                            </Link>
                          </>
                        ) : (
                          <Badge
                            color={
                              i.status === "published"
                                ? "success"
                                : i.status === "draft"
                                  ? "warning"
                                  : "gray"
                            }
                          >
                            {STATUS_LABEL[i.status]}
                          </Badge>
                        )}
                        {i.ends_at && Date.parse(i.ends_at) < Date.now() && (
                          <Badge color="error">Expirado</Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 text-end tabular-nums text-gray-500">{i.sort}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-500">
          <span>
            {list.length} {list.length === 1 ? "item" : "itens"}
            {activeSiteObj ? ` em ${activeSiteObj.name}` : ` de ${items.length} no total`}
          </span>
          {list.length > PAGE && (
            <div className="flex items-center gap-2">
              <Btn size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Anterior
              </Btn>
              <span>
                Página {page + 1} de {Math.ceil(list.length / PAGE)}
              </span>
              <Btn
                size="sm"
                variant="outline"
                disabled={(page + 1) * PAGE >= list.length}
                onClick={() => setPage(page + 1)}
              >
                Próxima
              </Btn>
            </div>
          )}
        </div>
      </Card>
    </>
  );
}

export default function CmsCollectionListPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CollectionListInner />
    </Suspense>
  );
}
