/** Códigos de módulo cadastrados em public.modules. */
export type OrgModuleCode =
  | "crm" | "projects" | "atendimento" | "core_ai" | "forms"
  | "tasks" | "finance" | "fiscal";

/** Módulos vendidos do Core Suite (ordem da tela). Agenda/Tarefas é base: sempre liberada. */
export const CORE_MODULES = ["crm", "projects", "atendimento", "core_ai", "forms"] as const;
export type CoreModuleCode = (typeof CORE_MODULES)[number];

export const ORG_MODULE_LABELS: Record<OrgModuleCode, string> = {
  crm: "CRM",
  projects: "Projetos",
  atendimento: "Atendimento",
  core_ai: "Core AI",
  forms: "Formulários",
  tasks: "Agenda e tarefas",
  finance: "Financeiro",
  fiscal: "Fiscal",
};

export const ORG_MODULE_HINTS: Record<CoreModuleCode, string> = {
  crm: "Dashboard, pipeline, leads, clientes e relatórios",
  projects: "Projetos, etapas, equipe e portal do cliente",
  atendimento: "Caixa de atendimento e conversas",
  core_ai: "Análise de leads com IA (franquia mensal)",
  forms: "Formulários de captação e link público",
};

/**
 * Dependências entre módulos: ligar a chave liga também os valores;
 * desligar um valor desliga quem depende dele.
 */
export const ORG_MODULE_DEPENDS_ON: Partial<Record<OrgModuleCode, OrgModuleCode[]>> = {
  core_ai: ["crm"],
  fiscal: ["finance"],
};

/**
 * Antes da migração 42 o catálogo não tinha Formulários/Atendimento/Core AI: eles vinham
 * dentro do CRM (e o Core AI só para a Valesafe). Completa a lista para nada sumir.
 */
export function withLegacyModules(modules: string[], catalog: Set<string>, organizationId: string): string[] {
  const out = new Set(modules);
  if (out.has("crm")) {
    if (!catalog.has("forms")) out.add("forms");
    if (!catalog.has("atendimento")) out.add("atendimento");
  }
  if (!catalog.has("core_ai") && organizationId === "bb176c8f-59db-4d67-89ba-9ef29767ae29" && out.has("crm")) out.add("core_ai");
  return [...out];
}

/**
 * Prefixos de rota por módulo (o mais longo vence). Rotas ausentes são a Base,
 * sempre liberada: Dashboard, Clientes, Agenda/Tarefas e Configurações.
 */
const ROUTE_MAP: { prefix: string; code: OrgModuleCode }[] = [
  { prefix: "/pipeline", code: "crm" },
  { prefix: "/comercial", code: "crm" },
  { prefix: "/leads", code: "crm" },
  { prefix: "/relatorios", code: "crm" },
  { prefix: "/formularios", code: "forms" },
  { prefix: "/atendimento", code: "atendimento" },
  { prefix: "/projetos", code: "projects" },
];

export function orgModuleForPath(pathname: string): OrgModuleCode | null {
  const sorted = [...ROUTE_MAP].sort((a, b) => b.prefix.length - a.prefix.length);
  for (const r of sorted) {
    if (pathname === r.prefix || pathname.startsWith(r.prefix + "/")) return r.code;
  }
  return null;
}

/**
 * Pessoa da equipe de projeto: perfil comum, com o módulo Projetos e sem o Comercial.
 * Ela enxerga só Projetos (e as tarefas designadas a ela); o resto do sistema fica oculto.
 */
export function isProjectOnlyAccess(a: { isSuperAdmin: boolean; isOrgAdmin: boolean; modules: string[] }) {
  return !a.isSuperAdmin && !a.isOrgAdmin && a.modules.includes("projects") && !a.modules.includes("crm");
}

/** Páginas liberadas para quem é só da equipe de projeto. */
export function projectOnlyAllows(pathname: string) {
  return /^\/(projetos|minhas-tarefas|app|ajuda)(\/|$)/.test(pathname);
}
