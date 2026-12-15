/**
 * Planos de venda do Core (assinatura pelo Asaas). Valores em reais.
 * Mudou preço ou o que o plano inclui? Mude aqui — a tela /assinatura e a cobrança leem daqui. Atualize também a validação de preço na RPC core_asaas_event e publique as funções.
 */
export type BillingCycle = "mensal" | "anual";

export const PLANS: Record<BillingCycle, {
  cycle: BillingCycle;
  name: string;
  price: number;
  asaasCycle: "MONTHLY" | "YEARLY";
  /** Valor mensal equivalente (para "price_monthly" e comparação). */
  monthly: number;
  note: string;
}> = {
  mensal: { cycle: "mensal", name: "Plano Core mensal", price: 169.9, asaasCycle: "MONTHLY", monthly: 169.9, note: "cobrado todo mês" },
  anual: { cycle: "anual", name: "Plano Core anual", price: 1699, asaasCycle: "YEARLY", monthly: 141.58, note: "cobrado uma vez por ano" },
};

/** O que o plano inclui (módulos reais do Core). */
export const PLAN_FEATURES = [
  "CRM e Pipeline com automações do kanban",
  "Formulários de captação com lead scoring",
  "Dashboard, relatórios e exportação em PDF/Excel",
  "Agenda e tarefas sincronizadas com o Google",
  "Projetos com modelos, etapas, equipe e portal do cliente",
  "Avisos no sino e por e-mail",
  "Logo e cores da sua empresa, tema claro e escuro",
  "Suporte pelo WhatsApp",
];

/** Dias de tolerância depois do vencimento antes de bloquear o acesso por falta de pagamento. */
export const GRACE_DAYS = 7;

export const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** CPF (11) ou CNPJ (14) com dígitos verificadores válidos. Devolve só os dígitos, ou null. */
export function validDocument(raw: string): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 11) {
    if (/^(\d)\1{10}$/.test(d)) return null;
    const calc = (n: number) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
      const r = (s * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return calc(9) === Number(d[9]) && calc(10) === Number(d[10]) ? d : null;
  }
  if (d.length === 14) {
    if (/^(\d)\1{13}$/.test(d)) return null;
    const calc = (n: number) => {
      const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      let s = 0;
      for (let i = 0; i < n; i++) s += Number(d[i]) * w[i]!;
      const r = s % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]) ? d : null;
  }
  return null;
}

/** Data de hoje em Brasília (AAAA-MM-DD). */
export function todayBR(now = new Date()): string {
  return new Date(now.getTime() - 3 * 3600000).toISOString().slice(0, 10);
}

/** Fim do período pago: vencimento + 1 mês ou + 1 ano (AAAA-MM-DD). */
export function periodEnd(dueDate: string, cycle: BillingCycle): string {
  const [y, m, d] = dueDate.slice(0, 10).split("-").map(Number) as [number, number, number];
  const base = new Date(Date.UTC(y, m - 1, d));
  if (cycle === "anual") base.setUTCFullYear(base.getUTCFullYear() + 1);
  else {
    const target = base.getUTCMonth() + 1;
    base.setUTCMonth(target);
    // 31/01 + 1 mês → 28/02 (não pula para março)
    if (base.getUTCMonth() !== target % 12) base.setUTCDate(0);
  }
  return base.toISOString().slice(0, 10);
}

export type BillingState = {
  billing_status: "pendente" | "ativo" | "atrasado" | "cancelado" | null;
  current_period_end: string | null;
  asaas_subscription_id: string | null;
};

/** Acesso bloqueado por falta de pagamento? Só para empresas cobradas pelo Asaas. */
export function billingBlocked(s: BillingState | null | undefined, now = Date.now()): boolean {
  if (!s?.asaas_subscription_id || !s.current_period_end) return false;
  if (s.billing_status !== "atrasado" && s.billing_status !== "cancelado") return false;
  const end = Date.parse(`${s.current_period_end.slice(0, 10)}T23:59:59-03:00`);
  const grace = s.billing_status === "atrasado" ? GRACE_DAYS * 86400000 : 0;
  return Number.isFinite(end) && now > end + grace;
}

/** Evento do Asaas → o que muda na assinatura (puro, testado). */
export function billingUpdateFor(
  event: string,
  payment: { dueDate?: string; invoiceUrl?: string } | null,
  cycle: BillingCycle,
): Partial<{ billing_status: BillingState["billing_status"]; current_period_end: string; last_invoice_url: string; paid: boolean }> | null {
  switch (event) {
    case "PAYMENT_CONFIRMED":
    case "PAYMENT_RECEIVED":
      return {
        billing_status: "ativo",
        paid: true,
        ...(payment?.dueDate ? { current_period_end: periodEnd(payment.dueDate, cycle) } : {}),
        ...(payment?.invoiceUrl ? { last_invoice_url: payment.invoiceUrl } : {}),
      };
    case "PAYMENT_OVERDUE":
      return { billing_status: "atrasado", ...(payment?.invoiceUrl ? { last_invoice_url: payment.invoiceUrl } : {}) };
    case "PAYMENT_CREATED":
    case "PAYMENT_UPDATED":
      return payment?.invoiceUrl ? { last_invoice_url: payment.invoiceUrl } : null;
    case "SUBSCRIPTION_DELETED":
    case "SUBSCRIPTION_INACTIVATED":
      return { billing_status: "cancelado" };
    default:
      return null;
  }
}
