/** Regras do plano Core AI (franquia mensal). Puro e testado. */

export const DEFAULT_AI_QUOTA = 300;

/** Início do mês corrente no horário de Brasília, em ISO (para filtrar o consumo). */
export function monthStartBR(now = new Date()): string {
  const br = new Date(now.getTime() - 3 * 3600_000);
  const y = br.getUTCFullYear();
  const m = String(br.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01T00:00:00-03:00`;
}

/** Nome do mês corrente em português ("dezembro de 2026"). */
export function monthLabelBR(now = new Date()): string {
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(now);
}

export type AiPlanState = { quota: number; used: number; active: boolean };

export function aiRemaining(p: AiPlanState): number {
  return Math.max(0, p.quota - p.used);
}

/** "ok" | "alerta" (80% ou mais) | "esgotado" | "inativo" */
export function aiLevel(p: AiPlanState): "ok" | "alerta" | "esgotado" | "inativo" {
  if (!p.active) return "inativo";
  if (p.quota <= 0 || p.used >= p.quota) return "esgotado";
  return p.used / p.quota >= 0.8 ? "alerta" : "ok";
}

export function aiPercent(p: AiPlanState): number {
  if (p.quota <= 0) return p.used > 0 ? 100 : 0;
  return Math.min(100, Math.round((p.used / p.quota) * 100));
}
