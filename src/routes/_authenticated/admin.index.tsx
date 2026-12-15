import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Building2, ChevronRight, Database, Sparkles, Timer, Users, Wallet } from "lucide-react";
import { listSubscriberHub } from "@/lib/platform/subscribers.functions";
import { StateBadge, UsageBar, brl, dateBR, mb, planLabel } from "@/components/admin/subscriber-ui";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({ meta: [{ title: "Visão geral — Central Administrativa" }] }),
  component: AdminOverview,
});

/** Painel de métricas da Central: clientes, receita, usuários, IA, banco e o que precisa de atenção. */
function AdminOverview() {
  const fn = useServerFn(listSubscriberHub);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["subscriber-hub"], queryFn: () => fn(), staleTime: 30_000 });

  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando métricas…</p>;
  if (isError || !data)
    return (
      <p className="text-sm">
        Não foi possível carregar. <button className="underline" onClick={() => refetch()}>Tentar de novo</button>
      </p>
    );

  // a empresa da própria Hublynx não é cliente
  const rows = data.rows.filter((r) => r.id !== "2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f");
  const active = rows.filter((r) => r.state === "ativo");
  const trials = rows.filter((r) => r.state === "teste").sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  const attention = rows.filter((r) => ["atrasado", "pendente", "teste_vencido"].includes(r.state));
  const mrr = active.reduce((a, r) => a + r.monthly, 0);
  const users = active.reduce((a, r) => a + r.users, 0);
  const aiUsed = active.reduce((a, r) => a + r.aiUsed, 0);
  const aiQuota = active.reduce((a, r) => a + (r.aiQuota ?? 0), 0);
  const db = active.reduce((a, r) => a + r.databaseMb, 0);

  const cards = [
    { label: "Clientes ativos", value: String(active.length), icon: Building2 },
    { label: "Receita recorrente", value: brl(mrr), icon: Wallet, sub: "por mês, pela tabela" },
    { label: "Usuários dos clientes", value: String(users), icon: Users },
    { label: "Core AI no mês", value: `${aiUsed}${aiQuota ? ` / ${aiQuota}` : ""}`, icon: Sparkles, sub: "análises usadas" },
    { label: "Em teste grátis", value: String(trials.length), icon: Timer },
    { label: "Banco dos clientes", value: mb(db), icon: Database },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Visão geral</h1>
        <p className="text-sm text-muted-foreground">Como está a operação do Core Suite hoje.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label} className="rounded-2xl p-4">
            <div className="flex items-center gap-2 text-muted-foreground">
              <c.icon className="h-4 w-4" />
              <span className="text-xs">{c.label}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{c.value}</p>
            {c.sub && <p className="text-xs text-muted-foreground">{c.sub}</p>}
          </Card>
        ))}
      </div>

      {attention.length > 0 && (
        <Card className="rounded-2xl border-amber-300 p-4 dark:border-amber-800">
          <p className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-amber-600" /> Precisa de atenção</p>
          <ul className="mt-2 divide-y text-sm">
            {attention.map((r) => (
              <li key={r.id}>
                <Link to="/admin/assinantes/$orgId" params={{ orgId: r.id }} className="flex items-center justify-between gap-3 py-2 hover:underline">
                  <span>{r.name}</span>
                  <StateBadge state={r.state} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b p-4">
          <p className="text-sm font-semibold">Clientes ativos</p>
          <Link to="/admin/assinantes" className="text-xs text-muted-foreground underline">Ver assinaturas</Link>
        </div>
        {active.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nenhum cliente ativo.</p>
        ) : (
          <ul className="divide-y">
            {active.map((r) => (
              <li key={r.id}>
                <Link to="/admin/assinantes/$orgId" params={{ orgId: r.id }} className="grid items-center gap-3 p-4 hover:bg-muted/40 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
                  <span>
                    <span className="font-medium">{r.name}</span>
                    <span className="block text-xs text-muted-foreground">{planLabel(r.plan) ?? "Plano Core"}{r.contract ? " · contrato" : ""}</span>
                  </span>
                  <span className="text-sm tabular-nums">{brl(r.monthly)}<span className="text-xs text-muted-foreground">/mês</span></span>
                  <span className="text-sm tabular-nums">{r.users} usuário(s)</span>
                  <span className="text-xs">
                    {r.aiQuota === null ? <span className="text-muted-foreground">Sem Core AI</span> : <>IA {r.aiUsed}/{r.aiQuota}<UsageBar used={r.aiUsed} limit={r.aiQuota} className="mt-1" /></>}
                  </span>
                  <ChevronRight className="hidden h-4 w-4 text-muted-foreground sm:block" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="overflow-hidden rounded-2xl">
        <div className="border-b p-4">
          <p className="text-sm font-semibold">Testes grátis recentes</p>
          <p className="text-xs text-muted-foreground">Cadastros pela landing coresuitecrm.com.br</p>
        </div>
        {trials.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nenhum teste em andamento.</p>
        ) : (
          <ul className="divide-y text-sm">
            {trials.slice(0, 10).map((r) => (
              <li key={r.id}>
                <Link to="/admin/assinantes/$orgId" params={{ orgId: r.id }} className="flex items-center justify-between gap-3 p-4 hover:bg-muted/40">
                  <span>
                    <span className="font-medium">{r.name}</span>
                    <span className="block text-xs text-muted-foreground">{r.responsible || r.email || "—"}</span>
                  </span>
                  <span className="text-right text-xs text-muted-foreground">
                    criado em {dateBR(r.createdAt)}
                    <span className="block">termina {dateBR(r.trialEndsAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
