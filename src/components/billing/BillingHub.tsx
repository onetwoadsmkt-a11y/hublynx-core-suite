import {PackageBuilder,SalesFlows,PlanTeam} from "./PackageBuilder";
import {tiers,type Package} from "@/lib/billing/catalog";
import "@/components/core-ai.css";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  UserPlus,
  FolderPlus,
  MessageCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import {
  applyPlanChange,
  planChoices,
  getMyBilling,
  type MyBilling,
} from "@/lib/billing/my-billing.functions";
import { aiPackages, computeBill } from "@/lib/billing/pricing";
import {
  brl,
  dateBR,
  mb,
  planLabel,
  UsageBar,
} from "@/components/admin/subscriber-ui";
import { cn } from "@/lib/utils";

/**
 * Administração › Assinatura no modelo aprovado (15/12/2026): Meu plano · Complementos · Uso · Faturas.
 * `checkout` = a tela de cobrança do Asaas (Pix/boleto), mostrada em Meu plano quando há algo a pagar.
 */

const WHATS = "https://wa.me/5512982618659?text=";
const wa = (msg: string) => WHATS + encodeURIComponent(msg);

const TABS = [
  { id: "plano", label: "Meu plano" },
  { id: "ajustar", label: "Ajustar plano" },
  { id:"team", label:"Usuários" },{id:"complementos", label:"Complementos"},
  { id: "uso", label: "Uso" },
  { id: "faturas", label: "Faturas" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const STATUS: Record<string, { label: string; cls: string }> = {
  ativo: {
    label: "Ativo",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  active: {
    label: "Ativo",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  trial: {
    label: "Em teste",
    cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  pendente: {
    label: "Aguardando pagamento",
    cls: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  atrasado: {
    label: "Atrasado",
    cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  cancelado: {
    label: "Cancelado",
    cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  suspenso: {
    label: "Suspenso",
    cls: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
  },
};

export function BillingHub({
  organizationId,
  checkout,
}: {
  organizationId: string;
  checkout: (embedded: boolean,selection:Package|null) => ReactNode;
}) {
  const fn = useServerFn(getMyBilling);
  const q = useQuery({
    queryKey: ["my-billing", organizationId],
    queryFn: () => fn({ data: { organizationId } }),
    staleTime: 30_000,
  });
  const [tab, setTab] = useState<Tab>("plano");
  const d = q.data;

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 md:py-9">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted-foreground">
            {d?.org.name ?? " "} · Administração
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            Assinatura
          </h1>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => q.refetch()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold hover:bg-muted"
            disabled={q.isFetching}
          >
            <RefreshCw
              className={cn("h-4 w-4", q.isFetching && "animate-spin")}
            />{" "}
            Atualizar
          </button>
          <a
            href={wa("Olá! Preciso de ajuda com a assinatura do Core.")}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold hover:bg-muted"
          >
            <MessageCircle className="h-4 w-4" /> Suporte
          </a>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Assinatura"
        className="flex gap-1 overflow-x-auto border-b"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "-mb-px min-h-11 shrink-0 whitespace-nowrap border-b-[3px] px-4 text-sm sm:text-[15px]",
              tab === t.id
                ? "border-primary font-bold text-foreground"
                : "border-transparent font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {q.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">
          Carregando a assinatura…
        </p>
      ) : q.isError || !d ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm">
            {q.error instanceof Error
              ? q.error.message
              : "Não foi possível carregar a assinatura."}
          </p>
          <button
            type="button"
            className="rounded-xl border px-4 py-2 text-sm font-semibold"
            onClick={() => q.refetch()}
          >
            Tentar novamente
          </button>
        </div>
      ) : tab === "plano" ? (
        <>
          <button
            type="button"
            className="rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground"
            onClick={() => setTab("ajustar")}
          >
            Montar ou ajustar plano
          </button>
          <PlanTab d={d} checkout={checkout} />
        </>
      ) : tab === "ajustar" ? (
        <PackageBuilder d={d} id={organizationId} key={String(d.selected?.revision)+JSON.stringify(d.pending)} done={()=>setTab("plano")} />
      ) : tab==="team" ? (
        <><PlanEditor d={d} id={organizationId} key={organizationId} />{d.selected&&<PlanTeam id={organizationId}/>}</>
      ) : tab === "complementos" ? (
        <>{d.selected?.config.bots?<SalesFlows id={organizationId} max={d.selected.config.bots}/>:null}
        {d.selected?<button onClick={()=>setTab("ajustar")} className="rounded-xl border p-3 font-semibold">Ajustar adicionais</button>:<AddonsTab d={d} edit={() => setTab("ajustar")} />}</>
      ) : tab === "uso" ? (
        <UsageTab d={d} />
      ) : (
        <InvoicesTab d={d} />
      )}

      <p className="text-xs text-muted-foreground">
        Pagamentos processados pelo Asaas · Pix, boleto ou cartão de crédito.
      </p>
    </main>
  );
}

// ---------------------------------------------------------------- Meu plano

function PlanTab({
  d,
  checkout,
}: {
  d: MyBilling;
  checkout: (embedded: boolean,selection:Package|null) => ReactNode;
}) {
  const trial = d.org.status === "trial";
  const st = trial
    ? "trial"
    : (d.plan.status ?? (d.org.status === "active" ? "ativo" : d.org.status));
  const badge = STATUS[st ?? ""] ?? STATUS.ativo;
  const needsCheckout =
    trial ||
    (d.plan.viaAsaas &&
      ["pendente", "atrasado", "cancelado"].includes(d.plan.status ?? "")) ||
    (!d.plan.viaAsaas && !d.plan.contract && !d.plan.name);
  const payUrl =
    d.plan.viaAsaas && ["pendente", "atrasado"].includes(d.plan.status ?? "")
      ? d.plan.invoiceUrl
      : null;
  const cap = d.terms.userCap;

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <section
          className="flex flex-col gap-5 rounded-2xl p-6"
          style={{
            background: "var(--band-bg, #071A3D)",
            color: "var(--band-fg, #fff)",
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm opacity-75">Plano assinado</span>
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-bold",
                badge.cls,
                "bg-white/90 dark:bg-white/90",
              )}
            >
              {badge.label}
            </span>
          </div>
          <div>
            <p className="text-2xl font-bold">
              {d.selected?tiers[d.selected.config.tier].name+" · Mensal":trial
                ? "Teste grátis do Core Suite"
                : d.plan.contract
                  ? "Plano Core · Contrato"
                  : `${planLabel(d.plan.name) ?? "Plano Core"}${d.plan.cycle === "anual" ? "" : " · Mensal"}`}
            </p>
            <p className="mt-1 text-sm opacity-75">
              {d.selected?.config.tier==="basic"?"CRM, Atendimento, Formulários e Agenda":"CRM, Atendimento, Formulários, Projetos, Agenda e portal do cliente"}
            </p>
          </div>
          <p className="flex items-baseline gap-1.5">
            <span className="text-4xl font-bold tracking-tight tabular-nums">
              {brl(d.bill.total)}
            </span>
            <span className="text-sm opacity-75">/mês</span>
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Tile
              k={
                trial
                  ? "Teste termina"
                  : d.plan.viaAsaas
                    ? "Próxima cobrança"
                    : "Renovação"
              }
              v={
                trial
                  ? dateBR(d.org.trialEndsAt)
                  : d.plan.viaAsaas
                    ? dateBR(d.plan.periodEnd)
                    : d.plan.autoRenew
                      ? "Automática, todo mês"
                      : "Manual"
              }
            />
            <Tile
              k="Forma de pagamento"
              v={
                d.plan.viaAsaas
                  ? "Asaas · Pix, boleto ou cartão"
                  : trial
                    ? "—"
                    : "Contrato direto"
              }
            />
          </div>
          <div className="flex flex-wrap gap-2.5">
            {payUrl && (
              <a
                href={payUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
              >
                Pagar agora
              </a>
            )}
            {trial && (
              <a
                href="#assinar"
                className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
              >
                Assinar agora
              </a>
            )}
            {!trial && (
              <a
                href={wa(
                  `Olá! Quero trocar a forma de pagamento da assinatura do Core (${d.org.name}).`,
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-xl bg-white/15 px-4 text-sm font-semibold"
              >
                Trocar forma de pagamento
              </a>
            )}
          </div>
          {!d.selected && !trial && d.plan.viaAsaas && d.plan.cycle !== "anual" && (
            <p className="text-sm opacity-90">
              Mude para o anual e ganhe 2 meses ·{" "}
              <a
                className="font-semibold underline"
                href={wa(
                  `Olá! Quero mudar a assinatura do Core (${d.org.name}) para o plano anual.`,
                )}
                target="_blank"
                rel="noreferrer"
              >
                Mudar para anual
              </a>
            </p>
          )}
        </section>

        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">Como sua mensalidade é calculada</h2>
          <ul className="divide-y">
            {d.bill.lines.map((l) => (
              <li
                key={l.key}
                className="flex items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{l.label}</p>
                  <p className="text-xs text-muted-foreground">{l.detail}</p>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-sm font-semibold tabular-nums",
                    l.free &&
                      l.amount === 0 &&
                      "text-emerald-700 dark:text-emerald-300",
                  )}
                >
                  {l.free && l.amount === 0
                    ? l.key === "base"
                      ? brl(0)
                      : l.key === "ai"
                        ? "Sem custo"
                        : "Grátis"
                    : brl(l.amount)}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t pt-3 text-[15px] font-bold">
            <span>Total por mês</span>
            <span className="tabular-nums">{brl(d.bill.total)}</span>
          </div>
          <p className="rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-900 dark:text-emerald-200">
            {d.selected?`${d.selected.config.full} vagas completas e ${d.selected.config.executors} de executor. Abra Usuários para incluir pessoas.`:d.terms.includedUsers
              ? `Seu contrato inclui até ${d.terms.includedUsers} usuários.`
              : `Você paga no máximo ${cap} usuários. A partir do ${cap + 1}º, sem custo.`}
            {d.bill.capped > 0
              ? ` ${d.bill.capped} usuário(s) sem custo pelo teto.`
              : ""}
          </p>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted-foreground">
              {d.people.full} completo(s) · {d.people.project} de projeto ·{" "}
              {d.people.portal} no portal
            </span>
            {!trial && (
              <a
                className="ml-auto text-muted-foreground underline"
                href={wa(
                  `Olá! Quero cancelar a assinatura do Core (${d.org.name}).`,
                )}
                target="_blank"
                rel="noreferrer"
              >
                Cancelar assinatura
              </a>
            )}
          </div>
        </section>
      </div>

      {needsCheckout && (
        <section id="assinar" className="scroll-mt-6">
          {checkout(true,d.selected)}
        </section>
      )}
    </div>
  );
}

function Tile({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl bg-white/10 px-3.5 py-3">
      <p className="text-xs opacity-75">{k}</p>
      <p className="mt-1 text-sm font-semibold">{v}</p>
    </div>
  );
}

// ---------------------------------------------------------------- Complementos

function AddonsTab({ d, edit }: { d: MyBilling; edit: () => void }) {
  const PRICES = d.prices;
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section className="core-ai-wave flex flex-col gap-4 rounded-2xl p-6 text-white">
        <h2 className="text-lg font-bold">Core AI</h2>
        <p>
          {d.ai.enabled
            ? `${d.ai.used} de ${d.ai.quota} análises usadas neste mês`
            : "Módulo não habilitado"}
        </p>
        <button
          type="button"
          className="self-start rounded-xl bg-[#00D084] px-4 py-3 font-semibold text-[#071A3D]"
          onClick={edit}
        >
          Ajustar plano
        </button>
      </section>
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Atendimento</h2>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold">
            WhatsApp
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Caixa de atendimento com as conversas dos leads e clientes, ligada ao
          Pipeline.
        </p>
<Link to="/atendimento" className="font-semibold underline">Abrir atendimento</Link>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-6">
        <h2 className="text-lg font-bold">Usuários</h2>
        <Price
          k="Usuário completo adicional"
          v={`${brl(PRICES.extraFullUser)}/mês`}
        />
        <Price
          k="Usuário de projeto (só executa tarefas)"
          v={`${brl(PRICES.projectUser)}/mês`}
        />
        <Price k="Cliente no portal" v="Grátis" good />
        <button className="self-start font-semibold underline" onClick={edit}>
          Adicionar usuário
        </button>
        <p className="text-xs text-muted-foreground">
          {d.terms.includedUsers
            ? `Seu contrato inclui até ${d.terms.includedUsers} usuários.`
            : `O plano inclui ${PRICES.includedFullUsers} usuários completos. Cobrados até ${d.terms.userCap} usuários.`}
        </p>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-6">
        <h2 className="text-lg font-bold">Armazenamento extra</h2>
        <p className="text-sm text-muted-foreground">
          O plano inclui {mb(d.usage.databaseLimitMb)} de banco e{" "}
          {mb(d.usage.storageLimitMb)} de arquivos.
        </p>
        <Price k="Extra 1 · +1 GB banco, +10 GB arquivos" v="Sob consulta" />
        <Price k="Extra 2 · +3 GB banco, +30 GB arquivos" v="Sob consulta" />
        <a
          href={wa(`Olá! Quero mais armazenamento no Core (${d.org.name}).`)}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-semibold underline"
        >
          Falar com o suporte
        </a>
      </section>
    </div>
  );
}

function Price({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-b pb-2.5 text-sm last:border-0">
      <span>{k}</span>
      <strong className={good ? "text-emerald-700 dark:text-emerald-300" : ""}>
        {v}
      </strong>
    </div>
  );
}

// ---------------------------------------------------------------- Uso

function UsageTab({ d }: { d: MyBilling }) {
  const PRICES = d.prices;
  const n = (v: number | null) =>
    v === null ? "—" : v.toLocaleString("pt-BR");
  const incl = d.selected?d.selected.config.full+d.selected.config.executors:d.terms.includedUsers;
  const rows: {
    label: string;
    value: string;
    used: number;
    limit: number;
    hint: string;
  }[] = [
    incl
      ? {
          label: "Usuários",
          value: `${d.people.full + d.people.project} de ${incl} incluídos`,
          used: d.people.full + d.people.project,
          limit: incl,
          hint: `${d.people.full} completos · ${d.people.project} de projeto`,
        }
      : {
          label: "Usuários completos",
          value: `${d.people.full} (${PRICES.includedFullUsers} incluídos)`,
          used: d.people.full,
          limit: PRICES.includedFullUsers,
          hint: `Adicional: ${brl(PRICES.extraFullUser)}/mês`,
        },
    ...(incl
      ? []
      : [
          {
            label: "Usuários de projeto",
            value: String(d.people.project),
            used: d.people.project,
            limit: Math.max(
              d.people.project,
              d.terms.userCap - PRICES.includedFullUsers,
            ),
            hint: `${brl(PRICES.projectUser)} cada`,
          },
        ]),
    ...(d.ai.enabled
      ? [
          {
            label: "Análises Core AI",
            value: `${d.ai.used} de ${d.ai.quota}`,
            used: d.ai.used,
            limit: d.ai.quota,
            hint: "Renova todo dia 1º",
          },
        ]
      : []),
    {
      label: "Banco de dados",
      value: `${mb(d.usage.databaseMb)} de ${mb(d.usage.databaseLimitMb)}`,
      used: d.usage.databaseMb,
      limit: d.usage.databaseLimitMb,
      hint: d.usage.measuredAt
        ? `Medido em ${dateBR(d.usage.measuredAt)}`
        : "Ainda não medido",
    },
    {
      label: "Arquivos",
      value: `${mb(d.usage.storageMb)} de ${mb(d.usage.storageLimitMb)}`,
      used: d.usage.storageMb,
      limit: d.usage.storageLimitMb,
      hint: "Anexos de tarefas, leads e planilhas",
    },
  ];
  const counts = [
    { label: "Leads", v: d.usage.leads },
    { label: "Clientes", v: d.usage.clients },
    { label: "Projetos ativos", v: d.usage.projects },
    { label: "Formulários", v: d.usage.forms },
    { label: "Pipelines", v: d.usage.pipelines },
    { label: "Clientes no portal", v: d.people.portal },
  ];
  return (
    <div className="space-y-5">
      <section className="grid gap-x-10 gap-y-6 rounded-2xl border bg-card p-6 md:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label}>
            <div className="flex justify-between gap-3 text-sm">
              <span className="font-semibold">{r.label}</span>
              <span className="text-muted-foreground tabular-nums">
                {r.value}
              </span>
            </div>
            <UsageBar used={r.used} limit={r.limit} className="mt-2 h-2" />
            <p className="mt-1.5 text-xs text-muted-foreground">{r.hint}</p>
          </div>
        ))}
      </section>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {counts.map((c) => (
          <div key={c.label} className="rounded-2xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{n(c.v)}</p>
            <p className="text-[11px] text-muted-foreground">Sem limite</p>
          </div>
        ))}
      </section>
      <p className="text-xs text-muted-foreground">
        Detalhes do armazenamento em{" "}
        <Link to="/configuracoes/consumo" className="underline">
          Configurações › Consumo
        </Link>
        .
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Faturas

const EVENT_STATUS: Record<
  string,
  { label: string; cls: string; open?: boolean }
> = {
  PAYMENT_CREATED: {
    label: "Em aberto",
    cls: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    open: true,
  },
  PAYMENT_UPDATED: {
    label: "Em aberto",
    cls: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    open: true,
  },
  PAYMENT_OVERDUE: {
    label: "Atrasada",
    cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    open: true,
  },
  PAYMENT_CONFIRMED: {
    label: "Paga",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  PAYMENT_RECEIVED: {
    label: "Paga",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  PAYMENT_REFUNDED: {
    label: "Estornada",
    cls: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
  },
  PAYMENT_DELETED: {
    label: "Cancelada",
    cls: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
  },
};

function InvoicesTab({ d }: { d: MyBilling }) {
  const rows = d.invoices.filter((i) => i.event.startsWith("PAYMENT_"));
  if (!d.plan.viaAsaas || rows.length === 0)
    return (
      <section className="rounded-2xl border bg-card p-6 text-sm">
        <p className="font-semibold">
          {d.plan.viaAsaas ? "Nenhuma fatura ainda." : "Contrato direto"}
        </p>
        <p className="mt-1 text-muted-foreground">
          {d.plan.viaAsaas
            ? "As faturas aparecem aqui assim que o Asaas gerar a primeira cobrança."
            : "As cobranças deste contrato são enviadas pela Hublynx. Precisa de uma segunda via? Fale com o suporte."}
        </p>
      </section>
    );
  return (
    <section className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-5 py-3 font-semibold">Vencimento</th>
            <th className="px-3 py-3 font-semibold">Descrição</th>
            <th className="px-3 py-3 font-semibold">Situação</th>
            <th className="px-5 py-3 text-right font-semibold">Ação</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const s = EVENT_STATUS[r.event] ?? {
              label: r.event,
              cls: "bg-muted",
            };
            return (
              <tr key={i} className="border-t">
                <td className="px-5 py-3.5">{dateBR(r.due)}</td>
                <td className="px-3 py-3.5">
                  {planLabel(d.plan.name) ?? "Plano Core"}
                </td>
                <td className="px-3 py-3.5">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs font-bold",
                      s.cls,
                    )}
                  >
                    {s.label}
                  </span>
                </td>
                <td className="px-5 py-3.5 text-right">
                  {s.open && d.plan.invoiceUrl ? (
                    <a
                      href={d.plan.invoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold underline"
                    >
                      Pagar
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {dateBR(r.at)}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function PlanEditor({ d, id }: { d: MyBilling; id: string }) {
  const qc = useQueryClient(),
    list = useServerFn(planChoices),
    save = useServerFn(applyPlanChange);
  const [mode, setMode] = useState<"full" | "project" | "ai">(
    d.enabled.includes("crm") ? "full" : "project",
  );
  const [email, setEmail] = useState(""),
    [member, setMember] = useState(""),
    [project, setProject] = useState("");
  const [quota, setQuota] = useState(d.ai.quota);
  const q = useQuery({
    queryKey: ["plan-choices", id],
    queryFn: () => list({ data: { organizationId: id } }),
    enabled: mode === "project",
  });
  const action = mode === "project" && member ? "link" : mode;
  const pack =
    mode === "ai"
      ? aiPackages(d.prices).find((x) => x.quota === quota)
      : undefined;
  const bill = d.selected?d.bill:computeBill({
    ...d.people,
    full: d.people.full + Number(action === "full"),
    project: d.people.project + Number(action === "project"),
    cycle: d.plan.cycle === "anual" ? "anual" : "mensal",
    prices: d.prices,
    terms: d.plan.contract ? d.terms : null,
    today: d.today,
    ai: pack
      ? { ...d.ai, active: true, quota: pack.quota, price: pack.price }
      : d.ai.enabled
        ? d.ai
        : null,
  });
  const delta = Math.round((bill.total - d.bill.total) * 100) / 100;
  const blocked=!!d.selected&&(mode==="ai"||action==="full"&&d.people.full>=d.selected.config.full||action==="project"&&d.people.project>=d.selected.config.executors);
  const ready = !blocked&&(
    mode === "ai"
      ? d.ai.enabled &&
        !!pack &&
        (!d.ai.active || quota !== d.ai.quota) &&
        quota >= d.ai.used
      : mode === "full"
        ? d.enabled.includes("crm") && !!email.trim()
        : d.enabled.includes("projects") &&
          !!project &&
          !!(email.trim() || member) &&
          !!q.data);
  const change = useMutation({
    mutationFn: () =>
      save({
        data: {
          organizationId: id,
          action,
          email:
            action === "project" || action === "full"
              ? email.trim()
              : undefined,
          project: mode === "project" ? project : undefined,
          member: action === "link" ? member : undefined,
          quota: mode === "ai" ? quota : undefined,
          previousQuota: d.quotaVersion,
          before: d.bill.total,
          after: bill.total,
        },
      }),
    onSuccess: (res) => {
      setEmail("");
      setMember("");
      setProject("");
      toast.success(
        res.invited
          ? "Usuário adicionado e convite enviado."
          : action === "ai"
            ? "Franquia do Core AI atualizada."
            : action === "link"
              ? "Integrante vinculado ao projeto."
              : "Usuário adicionado à conta.",
      );
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: async () => {
      await Promise.all(
        [
          "my-billing",
          "plan-choices","plan-team",
          "subscriber-hub",
          "subscriber-detail",
          "my-org-access",
          "core-ai-plan",
          "project-dashboard",
          "projects",
          "org-members",
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      );
    },
  });
  const input =
    "mt-2 block min-h-11 w-full min-w-0 rounded-xl border bg-background px-3 py-2 text-sm";
  const chosen = q.data?.projects.find((x) => x.id === project)?.name;
  const person =
    action === "link"
      ? q.data?.members.find((x) => x.id === member)?.full_name || member
      : email.trim();
  const description =
    mode === "ai"
      ? `Alterar o Core AI para ${quota} análises por mês`
      : mode === "full"
        ? `Adicionar ${person} como usuário completo`
        : `Adicionar ${person} a ${chosen} como executor`;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || change.isPending) return;
        if (
          window.confirm(
            d.org.name +
              "\\n" +
              description +
              "?\\nMensalidade de " +
              brl(d.bill.total) +
              " para " +
              brl(bill.total) +
              ". A alteração entra em vigor agora.",
          )
        )
          change.mutate();
      }}
    >
      <fieldset disabled={change.isPending} className="min-w-0 space-y-5">
        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              [
                "full",
                "Usuário da conta",
                UserPlus,
                d.people.full +
                  (d.people.full === 1 ? " completo" : " completos"),
              ],
              [
                "project",
                "Usuário de projeto",
                FolderPlus,
                d.people.project + " de projeto",
              ],
              [
                "ai",
                "Core AI",
                Sparkles,
                d.ai.used + " de " + d.ai.quota + " análises",
              ],
            ] as const
          ).filter(([key])=>!d.selected||key==="full"||key==="project"&&d.selected.config.tier!=="basic").map(([key, title, Icon, n]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                setMember("");
                setEmail("");
                setProject("");
                setQuota(d.ai.quota);
              }}
              className={cn(
                "rounded-2xl border p-4 text-left",
                mode === key
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : "bg-card hover:bg-muted",
              )}
            >
              <span className="flex items-center gap-2 font-semibold">
                <Icon className="size-4" />
                {title}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {n}
              </span>
            </button>
          ))}
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
          <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-5">
            {mode === "ai" ? (
              <>
                <h2 className="text-lg font-bold">Análises por mês</h2>
                {!d.ai.enabled ? (
                  <p>O módulo Core AI não está habilitado neste contrato.</p>
                ) : (
                  <>
                    {aiPackages(d.prices).map((p) => (
                      <label
                        key={p.quota}
                        className={cn(
                          "flex items-center gap-3 rounded-xl border p-4 text-sm",
                          p.quota === quota && "border-primary bg-primary/5",
                          p.quota < d.ai.used && "opacity-50",
                        )}
                      >
                        <input
                          type="radio"
                          name="quota"
                          checked={p.quota === quota}
                          disabled={p.quota < d.ai.used}
                          onChange={() => setQuota(p.quota)}
                        />
                        <span className="flex-1">
                          {p.quota.toLocaleString("pt-BR")} análises{" "}
                          {d.ai.active && p.quota === d.ai.quota && "· Atual"}
                          {p.quota < d.ai.used && " · Consumo já excedido"}
                        </span>
                        <strong>{p.price ? brl(p.price) : "Incluído"}</strong>
                      </label>
                    ))}
                    <p className="text-sm text-muted-foreground">
                      Você já usou {d.ai.used} análises. A troca mantém o
                      consumo do mês. Pacotes menores que o consumo ficam
                      disponíveis no próximo mês.
                    </p>
                    {d.ai.freeUntil && d.ai.freeUntil >= d.today && (
                      <p>
                        Isenção até {dateBR(d.ai.freeUntil)}. Depois vale o
                        preço do pacote selecionado.
                      </p>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <h2 className="text-lg font-bold">
                  {mode === "full"
                    ? "Adicionar usuário completo"
                    : "Adicionar ao projeto"}
                </h2>
                {mode === "project" ? (
                  <>
                    {q.isError ? (
                      <button type="button" onClick={() => q.refetch()}>
                        Falha ao carregar. Tentar novamente
                      </button>
                    ) : (
                      <>
                        <label className="block text-sm font-medium">
                          Projeto
                          <select
                            className={input}
                            required
                            value={project}
                            onChange={(e) => setProject(e.target.value)}
                          >
                            <option value="">
                              {q.isPending
                                ? "Carregando…"
                                : q.data?.projects.length
                                  ? "Selecione o projeto"
                                  : "Nenhum projeto em aberto"}
                            </option>
                            {q.data?.projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-medium">
                          Quem vai participar?
                          <select
                            className={input}
                            value={member}
                            onChange={(e) => {
                              setMember(e.target.value);
                              setEmail("");
                            }}
                          >
                            <option value="">Novo usuário de projeto</option>
                            {q.data?.members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.full_name || "Integrante"} ·{" "}
                                {m.id.slice(0, 6)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <p className="text-sm text-muted-foreground">
                          {member
                            ? "O integrante mantém suas permissões e não gera nova cobrança."
                            : "Acesso a Projetos e Tarefas como executor."}{" "}
                          {!d.restricted &&
                            "A conta permite visualizar os demais projetos."}
                        </p>
                      </>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Acesso aos módulos operacionais contratados, incluindo CRM.
                    Sem privilégios administrativos, fiscais ou financeiros.
                  </p>
                )}
                {!member && (
                  <>
                    <label className="block text-sm font-medium">
                      E-mail do usuário
                      <input
                        type="email"
                        required
                        maxLength={254}
                        className={input}
                        placeholder="nome@empresa.com.br"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Se o e-mail já tiver login, o acesso será liberado
                      imediatamente. Novos usuários recebem um convite para
                      definir a senha.
                    </p>
                  </>
                )}
                {!d.enabled.includes(mode === "full" ? "crm" : "projects") && (
                  <p role="alert">
                    O módulo necessário não está habilitado neste contrato.
                  </p>
                )}
              </>
            )}
          </section>
          <aside className="min-w-0 space-y-4 rounded-2xl border bg-card p-5">
            <h2 className="text-lg font-bold">Prévia da mensalidade</h2>
            <p className="text-sm text-muted-foreground">
              {action === "full"
                ? "Com mais um usuário completo"
                : action === "project"
                  ? "Com mais um usuário de projeto"
                  : action === "link"
                    ? "Sem adicionar outra licença"
                    : "Com a franquia selecionada"}
            </p>
            <Price k="Plano atual" v={brl(d.bill.total)} />
            {bill.lines
              .filter((l) => l.key !== "portal")
              .map((l) => (
                <Price key={l.key} k={l.label} v={brl(l.amount)} />
              ))}
            <Price
              k="Diferença mensal"
              v={(delta > 0 ? "+ " : "") + brl(delta)}
              good={delta <= 0}
            />
            <div
              aria-live="polite"
              className="flex flex-wrap justify-between gap-2 text-lg font-bold"
            >
              <span>Novo total</span>
              <span>{brl(bill.total)}/mês</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {blocked?"Sem vaga livre. Aumente a capacidade em Ajustar plano antes de convidar.":d.selected?"Esta inclusão utiliza uma vaga já contratada.":"A prévia considera as condições do contrato atual."}
            </p>
            <button
              type="submit"
              disabled={!ready || change.isPending}
              className="min-h-11 w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50"
            >
              {change.isPending
                ? "Salvando…"
                : mode === "ai"
                  ? "Confirmar pacote"
                  : action === "link"
                    ? "Vincular ao projeto"
                    : "Adicionar usuário"}
            </button>
          </aside>
        </div>
      </fieldset>
    </form>
  );
}
