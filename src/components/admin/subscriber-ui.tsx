import { cn } from "@/lib/utils";
import { ORG_MODULE_LABELS, type OrgModuleCode } from "@/lib/org/modules-map";

/** Peças visuais compartilhadas da Central de Assinaturas. */

export const STATE_LABEL: Record<string, string> = {
  ativo: "Ativo",
  teste: "Em teste",
  teste_vencido: "Teste vencido",
  pendente: "Pagamento pendente",
  atrasado: "Pagamento atrasado",
  suspenso: "Suspenso",
  cancelado: "Cancelado",
};

const STATE_TONE: Record<string, string> = {
  ativo: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  teste: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  teste_vencido: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  pendente: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  atrasado: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  suspenso: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
  cancelado: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

export function StateBadge({ state }: { state: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold", STATE_TONE[state] ?? "bg-muted")}>
      {STATE_LABEL[state] ?? state}
    </span>
  );
}

export function ModuleChips({ codes, empty = "Nenhum" }: { codes: string[]; empty?: string }) {
  if (!codes.length) return <span className="text-xs text-muted-foreground">{empty}</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {codes.map((c) => (
        <span
          key={c}
          className={cn(
            "rounded px-1.5 py-0.5 text-[11px] font-medium",
            c === "core_ai" ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" : "bg-muted",
          )}
        >
          {ORG_MODULE_LABELS[c as OrgModuleCode] ?? c}
        </span>
      ))}
    </div>
  );
}

/** Barra de consumo: verde até 80%, âmbar até 100%, vermelha acima. */
export function UsageBar({ used, limit, className }: { used: number; limit: number; className?: string }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const tone = limit > 0 && used >= limit ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.max(pct, used > 0 ? 2 : 0)}%` }} />
    </div>
  );
}

export const mb = (v: number) => (v >= 1024 ? `${(v / 1024).toFixed(1).replace(".", ",")} GB` : `${v.toFixed(v < 10 ? 1 : 0).replace(".", ",")} MB`);
export const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v ?? 0);
export const dateBR = (v: string | null | undefined) =>
  !v
    ? "—"
    : /^\d{4}-\d{2}-\d{2}$/.test(v)
      ? v.split("-").reverse().join("/") // data pura: sem fuso (senão vira o dia anterior)
      : new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(v));
export const dateTimeBR = (v: string | null | undefined) =>
  v ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(v)) : "—";

const PLAN_NAMES: Record<string, string> = {
  core_mensal: "Core Suite · Mensal",
  core_anual: "Core Suite · Anual",
  plano_core: "Plano Core",
  teste_14_dias: "Teste grátis de 14 dias",
};
/** Nome do plano para a tela (códigos do Asaas viram nomes). */
export const planLabel = (code: string | null | undefined) => (code ? PLAN_NAMES[code] ?? code : null);
