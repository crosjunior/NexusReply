/**
 * Módulos globais controlados exclusivamente pelo Administrador Global
 * em `/app/admin/modules`.
 *
 * Todos os módulos começam DESATIVADOS (`false`) para todas as empresas.
 * Quando desativado para um workspace:
 *   - o item não aparece no menu lateral / navegação mobile;
 *   - a página interna, ações e rotas públicas/webhooks não executam processamento.
 *
 * Persistência isolada em `workspaces.settings.modules[key] = true | false`
 * (separada de `settings.features`, que é gerenciada pelo admin da empresa).
 */

export type GlobalModuleKey = "maps_and_plants" | "institutional_landing" | "relationship";

export interface GlobalModuleDefinition {
  key: GlobalModuleKey;
  label: string;
  href: string;
  category: string;
  description: string;
  affectedRoutes: string[];
  navHrefs?: string[];
}

export const GLOBAL_ADMIN_MODULES: GlobalModuleDefinition[] = [
  {
    key: "maps_and_plants",
    label: "Mapa e Plantas",
    href: "/app/maps",
    category: "Vitrine & Imóveis",
    description:
      "Mapa interativo 2.5D/3D por pisos, gestão de disponibilidade de unidades, vitrine pública e sincronização por webhook.",
    affectedRoutes: ["/app/maps", "/mapa/[slug]", "/api/webhooks/map-units/[workspaceId]"],
    navHrefs: ["/app/maps"],
  },
  {
    key: "institutional_landing",
    label: "Landing Institucional",
    href: "/app/site-builder",
    category: "Vitrine & Imóveis",
    description:
      "Construtor legado de landing page institucional com SEO, destaque 3D e coleções em /site/[slug].",
    affectedRoutes: ["/app/site-builder", "/site/[slug]"],
    navHrefs: ["/app/site-builder"],
  },
  {
    key: "relationship",
    label: "Relacionamento",
    href: "/app/tickets",
    category: "Atendimento & Suporte",
    description:
      "Gestão de demandas, chamados e SLA, suporte a lojistas e empresários, filas de atendimento, Radar de Melhorias e Economia de Atendimento.",
    affectedRoutes: [
      "/app/tickets",
      "/app/queues",
      "/app/templates",
      "/app/inbox?area=relationship",
      "/app/inbox?area=public",
    ],
    navHrefs: [
      "/app/tickets",
      "/app/queues",
      "/app/templates",
      "/app/inbox?area=relationship",
      "/app/inbox?area=public",
    ],
  },
];

export const GLOBAL_MODULE_MAP: Record<GlobalModuleKey, GlobalModuleDefinition> = Object.fromEntries(
  GLOBAL_ADMIN_MODULES.map((m) => [m.key, m]),
) as Record<GlobalModuleKey, GlobalModuleDefinition>;

export const GLOBAL_MODULE_BY_HREF: Record<string, GlobalModuleKey> = Object.fromEntries(
  GLOBAL_ADMIN_MODULES.flatMap((m) => (m.navHrefs ?? [m.href]).map((h) => [h, m.key])),
);

/** Retorna true apenas quando `settings.modules[key] === true` (padrão: desligado). */
export function isGlobalModuleEnabled(
  settings: unknown,
  key: GlobalModuleKey,
): boolean {
  if (!settings || typeof settings !== "object") return false;
  const modules = (settings as { modules?: unknown }).modules;
  if (!modules || typeof modules !== "object") return false;
  return (modules as Record<string, unknown>)[key] === true;
}

export function getEnabledGlobalModules(settings: unknown): Record<GlobalModuleKey, boolean> {
  return {
    maps_and_plants: isGlobalModuleEnabled(settings, "maps_and_plants"),
    institutional_landing: isGlobalModuleEnabled(settings, "institutional_landing"),
    relationship: isGlobalModuleEnabled(settings, "relationship"),
  };
}
