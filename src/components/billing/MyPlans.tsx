import "@/components/core-ai.css";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CreditCard, MessageCircle, Sparkles } from "lucide-react";
import { getMyPlans } from "@/lib/ai/core-ai.functions";
import { aiLevel, aiPercent, aiRemaining, monthLabelBR } from "@/lib/ai/core-ai-plan";
import { UsageBar, brl, dateBR, planLabel } from "@/components/admin/subscriber-ui";

const STATUS: Record<string, string> = {
  ativo: "Ativa",
  active: "Ativa",
  trial: "Em teste",
  pendente: "Aguardando pagamento",
  atrasado: "Pagamento atrasado",
  cancelado: "Cancelada",
  suspenso: "Suspensa",
};
const WHATS = "https://wa.me/5512982618659?text=" + encodeURIComponent("Olá! Quero falar sobre o plano Core AI do Core Suite.");

/** Administração › Assinatura: o plano assinado e o plano Core AI, antes da cobrança. */
export function MyPlans({ organizationId }: { organizationId: string }) {
  const fn = useServerFn(getMyPlans);
  const { data } = useQuery({
    queryKey: ["my-plans", organizationId],
    queryFn: () => fn({ data: { organizationId } }),
    staleTime: 60_000,
  });
  if (!data) return null;
  const p = data.plan;
  const ai = data.ai;
  const trial = p.orgStatus === "trial";
  const st = { quota: ai.quota, used: ai.used, active: ai.active };
  const level = aiLevel(st);

  return (
    <section aria-label="Seus planos" className="mx-auto grid w-full max-w-5xl gap-4 px-4 pt-6 sm:px-6 md:grid-cols-2 md:pt-9">
      <div className="rounded-2xl border bg-card p-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <CreditCard className="h-4 w-4" /> Plano assinado
        </div>
        <p className="mt-2 text-xl font-semibold">
          {trial ? "Teste grátis do Core Suite" : planLabel(p.name) ?? "Plano Core"}
        </p>
        <dl className="mt-3 space-y-1.5 text-sm">
          <Line k="Situação" v={trial ? `Em teste até ${dateBR(p.trialEndsAt)}` : STATUS[p.status ?? ""] ?? p.status ?? "—"} />
          {!trial && p.price > 0 && <Line k="Valor" v={`${brl(p.price)}/mês${(p.cycle === "anual" || p.cycle === "YEARLY") ? " (anual)" : ""}`} />}
          {!trial && p.periodEnd && <Line k="Pago até" v={dateBR(p.periodEnd)} />}
          <Line k="Usuários" v={`${p.users}${p.contractedUsers ? ` de ${p.contractedUsers}` : ""}`} />
        </dl>
      </div>

      <div className={`rounded-2xl border p-5 ${ai.enabled ? "core-ai-wave text-white" : "bg-card"}`}>
        <div className={`flex items-center gap-2 text-sm ${ai.enabled ? "text-white/80" : "text-muted-foreground"}`}>
          <Sparkles className={`h-4 w-4 ${ai.enabled ? "text-[#35F5B0]" : ""}`} /> Plano Core AI
        </div>
        {ai.enabled ? (
          <>
            <p className="mt-2 text-xl font-semibold">{ai.quota} análises por mês</p>
            <p className="text-sm text-white/80">{ai.price > 0 ? `${brl(ai.price)}/mês` : "Incluído no seu contrato"}</p>
            <div className="mt-4">
              <div className="flex justify-between text-sm">
                <span>Usadas em {monthLabelBR()}</span>
                <span className="font-semibold tabular-nums">{ai.used} / {ai.quota}</span>
              </div>
              <UsageBar used={ai.used} limit={ai.quota} className="mt-1.5 h-2 bg-white/20" />
              <p className="mt-2 text-xs text-white/80">
                {level === "inativo"
                  ? "Plano pausado. Fale com a Hublynx."
                  : level === "esgotado"
                    ? "Franquia do mês esgotada: a IA volta no dia 1º ou ao ampliar o plano."
                    : `${aiRemaining(st)} análises disponíveis (${100 - aiPercent(st)}%). A franquia renova todo dia 1º.`}
              </p>
            </div>
            {(level === "esgotado" || level === "alerta") && (
              <a href={WHATS} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#071A3D]">
                <MessageCircle className="h-3.5 w-3.5" /> Ampliar a franquia
              </a>
            )}
          </>
        ) : (
          <>
            <p className="mt-2 text-xl font-semibold">Não contratado</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Análise de qualificação dos leads com inteligência artificial, com franquia mensal de análises.
            </p>
            <a href={WHATS} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
              <MessageCircle className="h-3.5 w-3.5" /> Quero o Core AI
            </a>
          </>
        )}
      </div>
    </section>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}
