"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { siteModules, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { Badge, Card, fmtDate, fmtDateTime, PageHeader, Spinner } from "@/components/cms-v2/ui";
import { RecurrenceDashboard } from "@/components/cms/RecurrenceDashboard";

const ACTION: Record<string, string> = { insert: "criou", update: "editou", delete: "excluiu" };

export default function CmsDashboardPage() {
  const cmsHref = useCmsHref();
  const { collections, sites: allSites, current } = useMeta();
  const site = allSites.find((s) => s.slug === current);
  const sites = site ? [site] : allSites;
  const mods = site ? siteModules(site, collections) : null;
  const cols = mods ? collections.filter((c) => mods.includes(c.key)) : collections;

  const [counts0, setCounts] = useState<
    { id: string; collection: string; status: string; sites: string[] }[] | null
  >(null);
  const [secIds, setSecIds] = useState<string[]>([]);
  const [audit0, setAudit] = useState<any[]>([]);
  const [ads0, setAds] = useState<any[]>([]);
  const [events0, setEvents] = useState<any[]>([]);
  const [stats0, setStats] = useState<any[]>([]);

  useEffect(() => {
    cmsApi.counts().then(setCounts).catch(() => setCounts([]));
    cmsApi.audit(200).then(setAudit).catch(() => {});
    cmsApi.items("anuncios").then(setAds).catch(() => {});
    cmsApi
      .items("eventos")
      .then((l) =>
        setEvents(
          l
            .filter((e) => (e.data?.data_inicio || "") >= new Date().toISOString().slice(0, 10))
            .sort((a, b) => (a.data?.data_inicio > b.data?.data_inicio ? 1 : -1)),
        ),
      )
      .catch(() => {});
    cmsApi.adStats().then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    if (site) {
      cmsApi
        .sections(site.slug)
        .then((l) => setSecIds(l.map((x) => x.id)))
        .catch(() => setSecIds([]));
    } else {
      setSecIds([]);
    }
  }, [site?.slug]);

  const inSite = (r: { sites: string[] }) => !site || r.sites.includes(site.slug);
  const counts = counts0 && counts0.filter((r) => inSite(r) || r.status === "draft");
  const ids = new Set((counts0 || []).filter(inSite).map((r) => r.id));
  const audit = (
    site
      ? audit0.filter((a) => a.entity_id === site.slug || ids.has(a.entity_id) || secIds.includes(a.entity_id))
      : audit0
  ).slice(0, 12);
  const events = events0.filter(inSite).slice(0, 6);
  const stats = site ? stats0.filter((r) => r.site === site.slug) : stats0;
  const ads = ads0.filter(inSite);
  const now = Date.now();
  const activeAds = ads.filter(
    (a) =>
      a.status === "published" &&
      (!a.starts_at || Date.parse(a.starts_at) <= now) &&
      (!a.ends_at || Date.parse(a.ends_at) >= now),
  );
  const views = stats.reduce((s, r) => s + Number(r.views || 0), 0);
  const clicks = stats.reduce((s, r) => s + Number(r.clicks || 0), 0);
  const revenue = activeAds.reduce((s, a) => s + (Number(a.data?.valor) || 0), 0);

  return (
    <>
      <PageHeader
        title={site ? `Painel · ${site.name}` : "Painel CMS"}
        desc={
          site
            ? "Indicadores filtrados pelo empreendimento escolhido no topo."
            : "Visão geral do conteúdo, da publicidade e das últimas alterações em todos os empreendimentos. Use o seletor no topo para filtrar."
        }
        actions={
          site && (
            <div className="flex flex-wrap gap-2">
              {site.url && (
                <a
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  Abrir LP ↗
                </a>
              )}
              <Link
                href={cmsHref(`/paginas/${site.slug}`)}
                className="inline-flex h-10 items-center rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600"
              >
                Editar página
              </Link>
            </div>
          )
        }
      />

      {/* Dashboard de Recorrência (5 KPIs + Solicitações Pendentes + PDF Executivo) */}
      <RecurrenceDashboard />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          site
            ? ["Coleções da página", cols.length, "🧩", `/paginas/${site.slug}`]
            : ["Landing pages", sites.length, "🌐", sites[0] ? `/paginas/${sites[0].slug}` : "/nova-pagina"],
          [
            "Itens publicados",
            counts
              ? counts.filter((c) => c.status === "published" && cols.some((k) => k.key === c.collection)).length
              : "…",
            "📦",
            `/c/${cols[0]?.key ?? "lojas"}`,
          ],
          ["Anúncios ativos", activeAds.length, "📣", "/publicidade"],
          ["Cliques em anúncios (30d)", clicks, "🖱️", "/publicidade"],
        ].map(([l, v, i, to]) => (
          <Link
            key={l as string}
            href={cmsHref(to as string)}
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-brand-300 dark:border-gray-800 dark:bg-white/[0.03]"
          >
            <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-gray-100 text-2xl dark:bg-gray-800">
              {i}
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400">{l}</p>
            <p className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">{v}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card title="Conteúdo por coleção e página" className="xl:col-span-2">
          {!counts ? (
            <Spinner />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="text-gray-500 dark:text-gray-400">
                    <th className="py-2 text-start font-medium">Coleção</th>
                    {sites.map((s) => (
                      <th key={s.slug} className="px-2 py-2 text-center font-medium">
                        <Link href={cmsHref(`/paginas/${s.slug}`)} className="hover:text-brand-500">
                          {s.name.split(" ")[0]}
                        </Link>
                      </th>
                    ))}
                    <th className="py-2 text-end font-medium">Rascunhos</th>
                  </tr>
                </thead>
                <tbody>
                  {cols.map((c) => {
                    const items = counts.filter((x) => x.collection === c.key);
                    const drafts = items.filter((x) => x.status === "draft").length;
                    return (
                      <tr key={c.key} className="border-t border-gray-100 dark:border-gray-800">
                        <td className="py-2.5">
                          <Link
                            href={cmsHref(`/c/${c.key}`)}
                            className="flex items-center gap-2 font-medium text-gray-800 hover:text-brand-500 dark:text-white/90"
                          >
                            <span aria-hidden>{c.icon}</span>
                            {c.name}
                          </Link>
                        </td>
                        {sites.map((s) => {
                          const uses = !s.modules?.length || s.modules.includes(c.key);
                          const n = items.filter(
                            (x) => x.status === "published" && x.sites.includes(s.slug),
                          ).length;
                          return (
                            <td key={s.slug} className="px-2 py-2.5 text-center">
                              {!uses ? (
                                <span className="text-gray-300 dark:text-gray-700" title="Não usada nesta página">
                                  ·
                                </span>
                              ) : (
                                <Link
                                  href={cmsHref(`/c/${c.key}?site=${s.slug}`)}
                                  className="inline-block min-w-8 rounded-md px-2 py-0.5 text-gray-700 hover:bg-brand-50 hover:text-brand-600 dark:text-gray-300 dark:hover:bg-white/5"
                                >
                                  {n}
                                </Link>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2.5 text-end">
                          {drafts > 0 ? <Badge color="warning">{drafts}</Badge> : <span className="text-gray-400">–</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card
            title="Publicidade"
            actions={
              <Link href={cmsHref("/publicidade")} className="text-sm text-brand-500 hover:underline">
                Abrir →
              </Link>
            }
          >
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-gray-500">Receita no ar</p>
                <p className="text-lg font-semibold text-gray-800 dark:text-white/90">
                  {revenue.toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                    maximumFractionDigits: 0,
                  })}
                </p>
              </div>
              <div>
                <p className="text-gray-500">Visualizações (30d)</p>
                <p className="text-lg font-semibold text-gray-800 dark:text-white/90">{views}</p>
              </div>
            </div>
          </Card>

          <Card
            title="Próximos eventos"
            actions={
              <Link href={cmsHref("/c/eventos")} className="text-sm text-brand-500 hover:underline">
                Ver todos →
              </Link>
            }
          >
            {events.length === 0 ? (
              <p className="text-sm text-gray-500">Nenhum evento futuro cadastrado.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {events.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-2">
                    <Link
                      href={cmsHref(`/c/eventos/${e.id}`)}
                      className="font-medium text-gray-800 hover:text-brand-500 dark:text-white/90"
                    >
                      {e.title}
                    </Link>
                    <Badge color="brand">{fmtDate(e.data?.data_inicio)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="Últimas alterações"
            actions={
              <Link href={cmsHref("/historico")} className="text-sm text-brand-500 hover:underline">
                Histórico →
              </Link>
            }
          >
            {audit.length === 0 ? (
              <p className="text-sm text-gray-500">Nenhuma alteração registrada ainda.</p>
            ) : (
              <ul className="space-y-2.5 text-sm">
                {audit.map((a) => (
                  <li key={a.id} className="flex flex-col">
                    <span className="text-gray-700 dark:text-gray-300">
                      <b>{a.actor ? String(a.actor).split("@")[0] : "sistema"}</b> {ACTION[a.action] || a.action}{" "}
                      <span className="text-gray-500">{a.summary}</span>
                    </span>
                    <span className="text-xs text-gray-400">{fmtDateTime(a.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
