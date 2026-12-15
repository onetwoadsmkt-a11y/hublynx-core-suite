/**
 * Tabela de preços do Core Suite e cálculo da mensalidade (puro e testado).
 * Mudou um preço? Mude aqui: a Assinatura do cliente e a Central leem daqui.
 * A cobrança automática do Asaas ainda usa só o Plano Core (supabase/functions/_shared/core-plans.ts).
 */

export type PriceTable = {
  /** Plano Core mensal: CRM, Formulários, Projetos, Agenda e portal do cliente. */
  core: number;
  /** Plano Core anual, valor por mês. */
  coreAnnualMonthly: number;
  includedFullUsers: number;
  extraFullUser: number;
  projectUser: number;
  /** Cobra no máximo este número de usuários (os incluídos contam). */
  userCap: number;
  /** Análises do Core AI incluídas no plano. */
  aiIncluded: number;
  /** Pacotes pagos do Core AI. */
  aiPacks: { quota: number; price: number }[];
};

/** Tabela padrão (Central › Configuração de planos grava por cima, em pricing_config "core.*"). */
export const DEFAULT_PRICES: PriceTable = {
  core: 169.9,
  coreAnnualMonthly: 141.58,
  includedFullUsers: 3,
  extraFullUser: 39.9,
  projectUser: 14.9,
  userCap: 10,
  aiIncluded: 50,
  aiPacks: [
    { quota: 300, price: 59.9 },
    { quota: 1000, price: 149.9 },
  ],
};
/** Compatibilidade: a tabela padrão. */
export const PRICES = DEFAULT_PRICES;

/** Chaves em pricing_config. */
export const PRICE_KEYS = {
  core: "core.plan_monthly",
  coreAnnualMonthly: "core.plan_annual_monthly",
  includedFullUsers: "core.included_full_users",
  extraFullUser: "core.extra_full_user",
  projectUser: "core.project_user",
  userCap: "core.user_cap",
  aiIncluded: "core.ai_included",
  ai1Quota: "core.ai_pack1_quota",
  ai1Price: "core.ai_pack1_price",
  ai2Quota: "core.ai_pack2_quota",
  ai2Price: "core.ai_pack2_price",
} as const;

/** Monta a tabela a partir de pricing_config (chave → valor); o que faltar vem do padrão. */
export function priceTableFrom(map: Record<string, number | undefined>): PriceTable {
  const v = (k: string, d: number) => (typeof map[k] === "number" && Number.isFinite(map[k]) ? (map[k] as number) : d);
  const D = DEFAULT_PRICES;
  return {
    core: v(PRICE_KEYS.core, D.core),
    coreAnnualMonthly: v(PRICE_KEYS.coreAnnualMonthly, D.coreAnnualMonthly),
    includedFullUsers: Math.round(v(PRICE_KEYS.includedFullUsers, D.includedFullUsers)),
    extraFullUser: v(PRICE_KEYS.extraFullUser, D.extraFullUser),
    projectUser: v(PRICE_KEYS.projectUser, D.projectUser),
    userCap: Math.round(v(PRICE_KEYS.userCap, D.userCap)),
    aiIncluded: Math.round(v(PRICE_KEYS.aiIncluded, D.aiIncluded)),
    aiPacks: [
      { quota: Math.round(v(PRICE_KEYS.ai1Quota, D.aiPacks[0].quota)), price: v(PRICE_KEYS.ai1Price, D.aiPacks[0].price) },
      { quota: Math.round(v(PRICE_KEYS.ai2Quota, D.aiPacks[1].quota)), price: v(PRICE_KEYS.ai2Price, D.aiPacks[1].price) },
    ],
  };
}

/** Pacotes do Core AI (o incluído primeiro). */
export function aiPackages(p: PriceTable = DEFAULT_PRICES) {
  return [{ quota: p.aiIncluded, price: 0, label: "Incluído no plano" }, ...p.aiPacks.map((x) => ({ ...x, label: `Core AI ${x.quota.toLocaleString("pt-BR")}` }))];
}
/** Compatibilidade: pacotes da tabela padrão. */
export const AI_PACKAGES = aiPackages(DEFAULT_PRICES);

export type MemberKind = "completo" | "projeto" | "portal";

/**
 * Tipo de usuário para a cobrança: administrador ou quem usa o CRM = completo;
 * só o módulo Projetos (executa tarefas) = projeto; cliente do portal = portal (grátis).
 */
export function memberKind(m: { role: string; modules: string[] }): MemberKind {
  if (m.role === "guest") return "portal";
  if (m.role === "org_admin" || m.role === "super_admin" || m.role === "owner") return "completo";
  if (m.modules.includes("projects") && !m.modules.includes("crm")) return "projeto";
  return "completo";
}

/** Condições especiais de um contrato (Central › assinante › Cobrança). */
export type ContractTerms = {
  /** Mensalidade fixa no lugar do Plano Core (ex.: Valesafe R$ 169,90). */
  fixedPrice: number | null;
  /** Usuários de qualquer tipo já incluídos (ex.: 10). Vazio = os 3 completos do plano. */
  includedUsers: number | null;
  userCap: number;
  autoRenew: boolean;
};

export const DEFAULT_TERMS: ContractTerms = { fixedPrice: null, includedUsers: null, userCap: DEFAULT_PRICES.userCap, autoRenew: true };

export type AiPlanInput = { quota: number; price: number | null; active: boolean; freeUntil: string | null } | null;

export type BillLine = { key: string; label: string; detail: string; amount: number; free?: boolean };

export function aiPackagePrice(quota: number, stored: number | null, prices: PriceTable = DEFAULT_PRICES): number {
  const pkg = aiPackages(prices).find((p) => p.quota === quota);
  return pkg ? pkg.price : Math.max(0, stored ?? 0);
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

/**
 * Mensalidade pela tabela. `today` = AAAA-MM-DD (Brasília).
 * Os incluídos são preenchidos primeiro pelos completos; os pagos seguem completos e depois
 * de projeto, até o teto de usuários cobrados.
 */
export function computeBill(input: {
  full: number;
  project: number;
  portal: number;
  cycle?: "mensal" | "anual" | null;
  terms?: Partial<ContractTerms> | null;
  ai: AiPlanInput;
  today: string;
  prices?: PriceTable;
}): { lines: BillLine[]; total: number; counted: number; free: number; capped: number } {
  const PRICES = input.prices ?? DEFAULT_PRICES;
  const t = { ...DEFAULT_TERMS, userCap: PRICES.userCap, ...(input.terms ?? {}) };
  const lines: BillLine[] = [];
  const fixed = t.fixedPrice != null && t.fixedPrice >= 0;
  const base = fixed ? (t.fixedPrice as number) : input.cycle === "anual" ? PRICES.coreAnnualMonthly : PRICES.core;
  const anyIncluded = t.includedUsers != null && t.includedUsers > 0;
  const cap = Math.max(0, t.userCap || PRICES.userCap);

  lines.push({
    key: "base",
    label: fixed ? "Plano Core (contrato)" : input.cycle === "anual" ? "Plano Core · anual" : "Plano Core",
    detail: anyIncluded
      ? `Inclui até ${t.includedUsers} usuários`
      : `Inclui ${PRICES.includedFullUsers} usuários completos e ${PRICES.aiIncluded} análises de IA`,
    amount: base,
  });

  // incluídos
  let fullLeft = input.full;
  let projLeft = input.project;
  let included = anyIncluded ? (t.includedUsers as number) : PRICES.includedFullUsers;
  const inclFull = Math.min(fullLeft, included);
  fullLeft -= inclFull;
  included -= inclFull;
  let inclProj = 0;
  if (anyIncluded) {
    inclProj = Math.min(projLeft, included);
    projLeft -= inclProj;
  }
  const freeUsers = inclFull + inclProj;
  // pagos até o teto
  let slots = Math.max(0, cap - freeUsers);
  const paidFull = Math.min(fullLeft, slots);
  slots -= paidFull;
  const paidProj = Math.min(projLeft, slots);
  const capped = fullLeft - paidFull + (projLeft - paidProj);

  const incl = anyIncluded ? (t.includedUsers as number) : PRICES.includedFullUsers;
  lines.push({
    key: "full",
    label: "Usuários completos",
    detail: anyIncluded
      ? `${input.full} no total · incluídos no contrato`
      : `${Math.min(input.full, incl)} de ${incl} incluídos${paidFull ? ` + ${paidFull} × ${brl(PRICES.extraFullUser)}` : ` · adicional ${brl(PRICES.extraFullUser)}`}`,
    amount: paidFull * PRICES.extraFullUser,
  });
  lines.push({
    key: "project",
    label: "Usuários de projeto",
    detail: paidProj
      ? `${paidProj} × ${brl(PRICES.projectUser)} · só executam tarefas${inclProj ? ` (+ ${inclProj} incluídos)` : ""}`
      : input.project
        ? `${input.project} incluídos no contrato`
        : `Nenhum · ${brl(PRICES.projectUser)} cada`,
    amount: paidProj * PRICES.projectUser,
  });
  lines.push({ key: "portal", label: "Clientes no portal", detail: `${input.portal} acompanhando projetos`, amount: 0, free: true });

  if (input.ai && input.ai.active) {
    const price = aiPackagePrice(input.ai.quota, input.ai.price, PRICES);
    const freeAi = !!input.ai.freeUntil && input.today <= input.ai.freeUntil.slice(0, 10);
    lines.push({
      key: "ai",
      label: `Core AI · ${input.ai.quota.toLocaleString("pt-BR")} análises/mês`,
      detail: price === 0 ? "Incluído no plano" : freeAi ? `Sem custo até ${dateBR(input.ai.freeUntil as string)} · depois ${brl(price)}` : brl(price),
      amount: freeAi ? 0 : price,
      free: price === 0 || freeAi,
    });
  }

  const total = Math.round(lines.reduce((a, l) => a + l.amount, 0) * 100) / 100;
  return { lines, total, counted: freeUsers + paidFull + paidProj, free: freeUsers, capped };
}

/** Faixa de aviso da cobrança (Asaas). `today`/datas = AAAA-MM-DD. */
export type BillingNotice =
  | { tone: "info" | "warn" | "danger"; title: string; text: string; days: number }
  | null;

export function billingNotice(
  b: { viaAsaas: boolean; status: string | null; periodEnd: string | null; lastDue: string | null; graceDays: number } | null,
  today: string,
  isAdmin: boolean,
): BillingNotice {
  if (!b || !b.viaAsaas) return null;
  const day = (d: string) => Date.parse(d.slice(0, 10) + "T12:00:00Z");
  const diff = (d: string) => Math.round((day(d) - day(today)) / 86400000);
  if (b.status === "atrasado") {
    const due = b.lastDue ?? b.periodEnd;
    const late = due ? Math.max(0, -diff(due)) : 0;
    const left = Math.max(0, b.graceDays - late);
    return isAdmin
      ? { tone: "danger", title: `Fatura atrasada${late ? ` há ${late} dia${late > 1 ? "s" : ""}` : ""}.`, text: left ? `O Core fica só para consulta em ${left} dia${left > 1 ? "s" : ""}.` : "O Core está só para consulta até o pagamento.", days: -late }
      : { tone: "danger", title: "A assinatura da empresa está atrasada.", text: "Avise o administrador para manter o acesso.", days: -late };
  }
  if (!isAdmin) return null;
  if (b.status === "pendente") return { tone: "warn", title: "Primeira fatura em aberto.", text: "Pague para ativar a assinatura.", days: 0 };
  if (b.status === "ativo" && b.periodEnd) {
    const d = diff(b.periodEnd);
    if (d === 0) return { tone: "warn", title: "Sua fatura vence hoje.", text: "Pague por Pix e o acesso segue normal.", days: 0 };
    if (d > 0 && d <= 7) return { tone: "info", title: `Sua fatura vence em ${d} dia${d > 1 ? "s" : ""}`, text: `(${dateBR(b.periodEnd)}).`, days: d };
  }
  return null;
}
