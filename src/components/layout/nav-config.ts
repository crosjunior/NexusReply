import {
  Home,
  Users,
  Building2,
  Package,
  CalendarCheck,
  CalendarDays,
  Kanban,
  Inbox,
  Headset,
  HelpCircle,
  Layers,
  FileText,
  Ticket,
  BookOpen,
  Bot,
  Workflow,
  Gauge,
  Zap,
  BarChart3,
  Upload,
  Building,
  Wand2,
  ShieldCheck,
  ShieldAlert,
  Globe,
  LayoutTemplate,
  Map,
  FolderKanban,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";
import type { Resource } from "@/lib/crm/rbac";

export interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  resource?: Resource;
  adminOnly?: boolean;
  superAdminOnly?: boolean;
}

export interface NavGroup {
  key: string;
  label: string | null;
  items: NavLink[];
}

/** Mapa de navegação separado por módulos: Comercial, Relacionamento (B2B + Visitantes), IA, Dados e Configurações. */
export const NAV_GROUPS: NavGroup[] = [
  { key: "home", label: null, items: [{ href: "/app", label: "Início", icon: Home, exact: true }] },
  {
    key: "commercial",
    label: "Comercial",
    items: [
      { href: "/app/inbox?area=commercial", label: "Inbox Comercial", icon: Inbox, resource: "conversations" },
      { href: "/app/contacts", label: "Contatos e Leads", icon: Users, resource: "contacts" },
      { href: "/app/deals", label: "Funis e negócios", icon: Kanban, resource: "deals" },
      { href: "/app/lead-intelligence", label: "Lead Intelligence", icon: Gauge, resource: "lead_intelligence" },
      { href: "/app/crm/companies", label: "Clientes", icon: Building2, resource: "companies" },
      { href: "/app/crm/products", label: "Produtos e serviços", icon: Package, resource: "products" },
      { href: "/app/calendar", label: "Agenda", icon: CalendarDays, resource: "activities" },
      { href: "/app/crm/activities", label: "Atividades", icon: CalendarCheck, resource: "activities" },
    ],
  },
  {
    key: "relationship",
    label: "Relacionamento",
    items: [
      { href: "/app/inbox?area=relationship", label: "Atendimento B2B", icon: Headset, resource: "conversations" },
      { href: "/app/inbox?area=public", label: "Visitantes", icon: HelpCircle, resource: "conversations" },
      { href: "/app/tickets", label: "Chamados e SLA", icon: Ticket, resource: "tickets" },
      { href: "/app/queues", label: "Filas de Atendimento", icon: Layers, resource: "tickets" },
      { href: "/app/templates", label: "Respostas e templates", icon: FileText, resource: "conversations" },
    ],
  },
  {
    key: "ai",
    label: "IA e Automação",
    items: [
      { href: "/app/cms", label: "CMS & Landing Pages", icon: Globe, resource: "cms" },
      { href: "/app/maps", label: "Mapa e Plantas", icon: Map, resource: "cms" },
      { href: "/app/site-builder", label: "Landing Institucional", icon: LayoutTemplate, resource: "cms" },
      { href: "/app/agents", label: "Agentes & Canais", icon: Bot, resource: "agents" },
      { href: "/app/forms", label: "Formulários", icon: ClipboardList, resource: "agents" },
      { href: "/app/flows", label: "Fluxos Instagram", icon: Workflow, resource: "flows" },
      { href: "/app/knowledge", label: "Conhecimento", icon: BookOpen, resource: "knowledge" },
      { href: "/app/automations", label: "Automações", icon: Zap, resource: "automations" },
    ],
  },
  {
    key: "insights",
    label: "Dados",
    items: [
      { href: "/app/reports", label: "Relatórios", icon: BarChart3, resource: "reports" },
      { href: "/app/imports", label: "Importação", icon: Upload, resource: "imports" },
    ],
  },
  {
    key: "settings",
    label: "Configurações",
    items: [
      { href: "/app/workspaces", label: "Workspace & Grupo", icon: FolderKanban, resource: "company_profile" },
      { href: "/app/company", label: "Administração da empresa", icon: Building, resource: "company_profile" },
      { href: "/app/wizard", label: "Wizard de implantação", icon: Wand2, resource: "company_profile" },
      { href: "/app/ajuda", label: "Central de Ajuda", icon: BookOpen },
      { href: "/app/admin/errors", label: "Gestão de Erros", icon: ShieldAlert, adminOnly: true },
      { href: "/app/admin", label: "Console global", icon: ShieldCheck, superAdminOnly: true },
    ],
  },
];

export function isActive(path: string, href: string, exact?: boolean, search?: string | null) {
  const [baseHref, queryHref] = href.split("?");
  if (queryHref) {
    if (path !== baseHref) return false;
    const targetParams = new URLSearchParams(queryHref);
    const currentParams = new URLSearchParams(search ?? "");
    for (const [k, v] of targetParams.entries()) {
      if (currentParams.get(k) !== v) return false;
    }
    return true;
  }
  if (exact) return path === baseHref;
  if (baseHref === "/app/admin" && path.startsWith("/app/admin/errors")) return false;
  return path === baseHref || path.startsWith(baseHref + "/");
}
