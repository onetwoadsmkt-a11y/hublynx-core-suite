import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock3,
  CircleAlert,
  Copy,
  RefreshCw,
  Search,
  ReceiptText,
} from "lucide-react";
import { toast } from "sonner";
import { listCoreBilling } from "@/lib/platform/platform.functions";
import { brl, PLANS } from "@/lib/billing/plans";

export const Route = createFileRoute("/_authenticated/admin/cobrancas")({
  head: () => ({ meta: [{ title: "Cobranças · Core Suite" }] }),
  component: BillingAdmin,
});

const states: Record<string, string> = {
  pendente: "Aguardando",
  atrasado: "Em atraso",
  ativo: "Em dia",
  revisao: "Em análise",
  processando: "Processando",
  direto: "Contrato direto",
  teste: "Em teste",
  cancelado: "Cancelada",
  suspenso: "Suspensa",
};
const events: Record<string, string> = {
  PAYMENT_CREATED: "Cobrança gerada",
  PAYMENT_UPDATED: "Cobrança atualizada",
  PAYMENT_RECEIVED: "Pagamento recebido",
  PAYMENT_CONFIRMED: "Pagamento confirmado",
  PAYMENT_OVERDUE: "Cobrança vencida",
  SUBSCRIPTION_INACTIVATED: "Assinatura inativada",
  SUBSCRIPTION_DELETED: "Assinatura encerrada",
};
const order = [
  "revisao",
  "atrasado",
  "pendente",
  "processando",
  "ativo",
  "direto",
  "teste",
  "suspenso",
  "cancelado",
];
const day = (v?: string | null) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "—");
const stamp = (v: string) =>
  new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const secondary =
  "inline-flex items-center justify-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60";
async function copyLink() {
  try {
    await navigator.clipboard.writeText("https://core.hublynx.com.br/assinatura");
    toast.success("Link da página de assinatura copiado.");
  } catch {
    toast.error("Não foi possível copiar. Abra a página de assinatura e copie o endereço.");
  }
}
function BillingAdmin() {
  const fn = useServerFn(listCoreBilling);
  const [sandbox, setSandbox] = useState(false),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState(""),
    [open, setOpen] = useState(""),
    [limit, setLimit] = useState(20);
  const q = useQuery({
    queryKey: ["admin-billing", sandbox],
    queryFn: () => fn({ data: { environment: sandbox ? "sandbox" : "production" } }),
    retry: false,
    refetchOnWindowFocus: true,
    staleTime: 15000,
    gcTime: 0,
  });
  const rows = q.data ?? [];
  const reset = () => {
    setOpen("");
    setLimit(20);
  };
  const choose = (v: string) => {
    setFilter(v);
    reset();
  };
  const selected = rows
    .filter(
      (r) =>
        (!filter || (filter === "asaas" ? r.viaAsaas : r.state === filter)) &&
        normalize(r.name).includes(normalize(search.trim())),
    )
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name, "pt-BR"));
  const cards = [
    { key: "asaas", label: "Vínculos Asaas", icon: ReceiptText, color: "text-blue-600 dark:text-blue-300" },
    { key: "ativo", label: "Em dia", icon: CheckCircle2, color: "text-emerald-700 dark:text-emerald-300" },
    { key: "pendente", label: "Aguardando", icon: Clock3, color: "text-amber-700 dark:text-amber-300" },
    { key: "atrasado", label: "Em atraso", icon: CircleAlert, color: "text-rose-600 dark:text-rose-300" },
  ];
  return (
    <main className="min-w-0 space-y-5 pb-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Cobranças</h1>
          <p className="mt-1 text-sm text-muted-foreground">Acompanhe as assinaturas do Core por empresa.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} onClick={() => q.refetch()} disabled={q.isFetching}>
            <RefreshCw size={15} className={q.isFetching ? "animate-spin" : ""} />
            Atualizar
          </button>
          <button
            onClick={copyLink}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Copy size={15} />
            Copiar link de assinatura
          </button>
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-muted p-1">
          {["Produção", "Sandbox"].map((v, i) => (
            <button
              key={v}
              aria-pressed={sandbox === !!i}
              className={
                "rounded-lg px-4 py-1.5 text-sm font-medium " +
                (sandbox === !!i ? "bg-card shadow-sm" : "text-muted-foreground")
              }
              onClick={() => {
                setSandbox(!!i);
                choose("");
                setSearch("");
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {sandbox
            ? "Simulações sem efeito no acesso real."
            : "O link abre a assinatura da empresa selecionada pelo cliente após o login."}
        </span>
      </div>
      {q.isPending ? (
        <p role="status">Carregando cobranças…</p>
      ) : q.isError ? (
        <p role="alert" className="rounded-xl border p-5 text-destructive">
          Não foi possível consultar as cobranças. Confira seu acesso e tente atualizar.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {cards.map(({ key, label, icon: Icon, color }) => (
              <button
                key={key}
                onClick={() => choose(filter === key ? "" : key)}
                aria-pressed={filter === key}
                className={
                  "rounded-2xl border bg-card p-4 text-left transition hover:shadow-sm " +
                  (filter === key ? "border-blue-500 ring-1 ring-blue-500" : "")
                }
              >
                <span className="flex items-center justify-between gap-1 text-sm text-muted-foreground">
                  {label}
                  <Icon size={18} className={color} />
                </span>
                <strong className="mt-2 block text-3xl font-semibold tabular-nums">
                  {rows.filter((r) => (key === "asaas" ? r.viaAsaas : r.state === key)).length}
                </strong>
              </button>
            ))}
          </div>
          {rows.some((r) => r.state === "revisao") && (
            <button
              onClick={() => choose("revisao")}
              className="w-full rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-left text-sm"
            >
              Há solicitações em análise. Confira o Asaas antes de repetir uma cobrança. Ver empresas →
            </button>
          )}
          <section className="overflow-hidden rounded-2xl border bg-card">
            <div className="flex flex-wrap items-center gap-3 border-b p-4">
              <label className="flex min-w-0 flex-auto items-center gap-2 rounded-lg border bg-background px-3 focus-within:ring-2 focus-within:ring-blue-500">
                <Search size={16} className="text-muted-foreground" />
                <input
                  aria-label="Buscar empresa"
                  placeholder="Buscar empresa"
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    reset();
                  }}
                />
              </label>
              <select
                aria-label="Situação da cobrança"
                className="rounded-lg border bg-background p-2 text-sm"
                value={filter}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Todas as situações</option>
                <option value="asaas">Vínculos Asaas</option>
                {order.map((k) => (
                  <option key={k} value={k}>
                    {states[k]}
                  </option>
                ))}
              </select>
              <span className="text-xs tabular-nums text-muted-foreground">
                {selected.length} {selected.length === 1 ? "empresa" : "empresas"}
              </span>
            </div>
            <div className="hidden grid-cols-[2fr_1fr_1.1fr_1.2fr_20px] gap-4 bg-muted/45 px-5 py-3 text-xs font-medium text-muted-foreground md:grid">
              {["Empresa", "Plano", "Último pagamento", "Situação"].map((v) => (
                <span key={v}>{v}</span>
              ))}
            </div>
            {!selected.length && (
              <div className="p-9 text-center text-sm text-muted-foreground">
                {search || filter
                  ? "Nenhuma empresa com esses filtros."
                  : sandbox
                    ? "Nenhuma simulação registrada."
                    : "Nenhuma empresa cadastrada."}
                {(search || filter) && (
                  <button
                    className="ml-2 underline"
                    onClick={() => {
                      choose("");
                      setSearch("");
                    }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            )}
            {selected.slice(0, limit).map((r) => {
              const plan = r.cycle === "mensal" || r.cycle === "anual" ? PLANS[r.cycle] : null;
              const expanded = open === r.id;
              const tone =
                r.state === "ativo"
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : r.state === "atrasado"
                    ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    : ["pendente", "revisao"].includes(r.state)
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                      : "bg-muted text-muted-foreground";
              return (
                <div className="border-t first:border-t-0" key={r.id}>
                  <button
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? "" : r.id)}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-2 px-4 py-4 text-left text-sm hover:bg-muted/35 md:grid-cols-[2fr_1fr_1.1fr_1.2fr_20px] md:gap-4 md:px-5"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-xs font-bold text-blue-700 sm:flex dark:text-blue-300">
                        {r.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="truncate font-medium">{r.name}</span>
                    </span>
                    <span className="hidden md:block">
                      {plan?.cycle === "anual" ? "Anual" : plan ? "Mensal" : "—"}
                    </span>
                    <span className="hidden text-muted-foreground md:block">
                      {r.paidAt
                        ? new Date(r.paidAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
                        : "—"}
                    </span>
                    <span className={"w-fit rounded-full px-2.5 py-1 text-xs font-medium " + tone}>
                      {states[r.state] ?? r.state}
                    </span>
                    <ChevronDown size={16} className={expanded ? "rotate-180" : ""} />
                  </button>
                  {expanded && (
                    <div className="grid gap-4 bg-muted/30 p-5 text-sm md:grid-cols-2">
                      <div className="space-y-2">
                        <h3 className="break-words font-semibold">{r.name}</h3>
                        {plan && (
                          <p>
                            Plano {plan.cycle} · {brl(plan.price)} por {plan.cycle === "anual" ? "ano" : "mês"}
                          </p>
                        )}
                        {r.created && <p>Solicitação em {stamp(r.created)}</p>}
                        {r.paidAt && <p>Último pagamento em {stamp(r.paidAt)}</p>}
                        {r.periodEnd && <p>Fim do período em {day(r.periodEnd)}</p>}
                        {!r.viaAsaas && <p className="text-muted-foreground">Sem cobrança vinculada ao Asaas.</p>}
                        <Link
                          to="/admin/assinaturas"
                          className="inline-flex items-center gap-1 font-medium underline"
                        >
                          Gerenciar assinaturas <ArrowUpRight size={14} />
                        </Link>
                      </div>
                      <div>
                        <h3 className="mb-2 font-semibold">Últimos eventos do Asaas</h3>
                        {!r.events.length ? (
                          <p className="text-muted-foreground">Nenhum evento registrado.</p>
                        ) : (
                          <ol>
                            {r.events.map((e, i) => (
                              <li key={i} className="border-l-2 border-blue-500/40 pb-2 pl-3">
                                {events[e.event] ?? e.event}
                                <p className="text-xs text-muted-foreground">
                                  {stamp(e.at)}
                                  {e.due ? " · Vencimento em " + day(e.due) : ""}
                                </p>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {selected.length > limit && (
              <button className="w-full border-t p-3 text-sm font-medium" onClick={() => setLimit(limit + 20)}>
                Ver mais empresas
              </button>
            )}
          </section>
        </>
      )}
    </main>
  );
}
