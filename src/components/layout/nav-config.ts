import {
  Home,
  Users,
  Building2,
  Package,
  CalendarCheck,
  Kanban,
  Inbox,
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
  MessageSquare,
  Wand2,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { Resource } from "@/lib/crm/rbac";

export interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  resource?: Resource;
  superAdminOnly?: boolean;
}

export interface NavGroup {
  key: string;
  label: string | null;
  items: NavLink[];
}

/** Mapa de navegação (PRD §5) com os módulos existentes preservados. */
export const NAV_GROUPS: NavGroup[] = [
  { key: "home", label: null, items: [{ href: "/app", label: "Início", icon: Home, exact: true }] },
  {
    key: "crm",
    label: "CRM",
    items: [
      { href: "/app/contacts", label: "Contatos", icon: Users, resource: "contacts" },
      { href: "/app/crm/companies", label: "Empresas", icon: Building2, resource: "companies" },
      { href: "/app/crm/products", label: "Produtos e serviços", icon: Package, resource: "products" },
      { href: "/app/crm/activities", label: "Atividades", icon: CalendarCheck, resource: "activities" },
      { href: "/app/deals", label: "Funis e negócios", icon: Kanban, resource: "deals" },
    ],
  },
  {
    key: "service",
    label: "Atendimento",
    items: [
      { href: "/app/inbox", label: "Inbox omnichannel", icon: Inbox, resource: "conversations" },
      { href: "/app/tickets", label: "Chamados e SLA", icon: Ticket, resource: "tickets" },
      { href: "/app/templates", label: "Respostas e templates", icon: FileText, resource: "conversations" },
    ],
  },
  {
    key: "ai",
    label: "IA e Automação",
    items: [
      { href: "/app/agents", label: "Agentes IA", icon: Bot, resource: "agents" },
      { href: "/app/flows", label: "Fluxos (chatbot)", icon: Workflow, resource: "flows" },
      { href: "/app/knowledge", label: "Conhecimento", icon: BookOpen, resource: "knowledge" },
      { href: "/app/lead-intelligence", label: "Lead Intelligence", icon: Gauge, resource: "lead_intelligence" },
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
      { href: "/app/company", label: "Administração da empresa", icon: Building, resource: "company_profile" },
      { href: "/app/settings", label: "Conexões e canais", icon: MessageSquare, resource: "channels" },
      { href: "/app/wizard", label: "Wizard de implantação", icon: Wand2, resource: "company_profile" },
      { href: "/app/admin", label: "Console global", icon: ShieldCheck, superAdminOnly: true },
    ],
  },
];

export function isActive(path: string, href: string, exact?: boolean) {
  if (exact) return path === href;
  return path === href || path.startsWith(href + "/");
}
