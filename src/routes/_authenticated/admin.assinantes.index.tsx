import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Building2, ChevronRight, CircleCheck, Trash2, Search, Sparkles, Wallet } from "lucide-react";
import { toast } from "sonner";
import { listSubscriberHub } from "@/lib/platform/subscribers.functions";
import { createSubscriber } from "@/lib/subscriptions/subscriptions.functions";
import type { NewSubscriberInput } from "@/lib/org/access-rules";
import { NewSubscriberDialog } from "@/components/admin/NewSubscriberDialog";
import { ModuleChips, StateBadge, UsageBar, brl, mb, planLabel } from "@/components/admin/subscriber-ui";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/assinantes/")({
  head: () => ({
    meta: [
      { title: "Assinaturas — Central Administrativa" },
      { name: "description", content: "Empresas assinantes do Core Suite: status, plano, usuários, módulos e consumo." },
    ],
  }),
  component: SubscribersPage,
});

const FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "ativo", label: "Ativos" },
  { key: "teste", label: "Em teste" },
  { key: "atencao", label: "Atenção" },
  { key: "inativo", label: "Suspensos e cancelados" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

function matches(state: string, f: Filter) {
  if (f === "todos") return true;
  if (f === "atencao") return ["atrasado", "pendente", "teste_vencido"].includes(state);
  if (f === "inativo") return state === "suspenso" || state === "cancelado";
  return state === f;
}

function SubscribersPage() {
  const fn = useServerFn(listSubscriberHub);
  const create = useServerFn(createSubscriber);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["subscriber-hub"], queryFn: () => fn(), staleTime: 30_000 });
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");

  const createMut = useMutation({
    mutationFn: (v: NewSubscriberInput) => create({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subscriber-hub"] });
      toast.success("Assinante criado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // a empresa da própria Hublynx não é cliente
  const rows = (data?.rows ?? []).filter((r) => r.id !== "2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f");
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        matches(r.state, filter) &&
        (!term || [r.name, r.responsible, r.email].some((v) => (v ?? "").toLowerCase().includes(term))),
    );
  }, [rows, q, filter]);

  const active = rows.filter((r) => r.state === "ativo");
  const mrr = active.reduce((a, r) => a + r.monthly, 0);
  const aiTotal = rows.reduce((a, r) => a + r.aiUsed, 0);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter((r) => matches(r.state, f.key)).length]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Assinaturas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cada empresa com o plano, a situação, os usuários, os módulos liberados e o consumo.
          </p>
        </div>
        <NewSubscriberDialog onCreate={(v) => createMut.mutateAsync(v)} pending={createMut.isPending} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={Building2} label="Empresas" value={String(rows.length)} />
        <Stat icon={CircleCheck} label="Assinaturas ativas" value={String(active.length)} />
        <Stat icon={Wallet} label="Receita recorrente" value={brl(mrr)} />
        <Stat icon={Sparkles} label="Análises Core AI no mês" value={data?.aiReady === false ? "—" : String(aiTotal)} />
      </div>

      <Card className="overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar empresa, responsável ou e-mail" className="pl-8" aria-label="Buscar assinante" />
          </div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  filter === f.key ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {f.label} <span className="opacity-70">{counts[f.key]}</span>
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Carregando assinantes…</p>
        ) : isError ? (
          <div className="p-8 text-center text-sm">
            Não foi possível carregar.{" "}
            <button className="underline" onClick={() => refetch()}>Tentar de novo</button>
          </div>
        ) : shown.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Nenhum assinante neste filtro.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Empresa</th>
                  <th className="px-3 py-2 font-medium">Situação</th>
                  <th className="px-3 py-2 font-medium">Plano</th>
                  <th className="px-3 py-2 font-medium">Usuários</th>
                  <th className="px-3 py-2 font-medium">Módulos</th>
                  <th className="px-3 py-2 font-medium">Banco</th>
                  <th className="px-3 py-2 font-medium">Core AI</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer border-t hover:bg-muted/40"
                    onClick={() => navigate({ to: "/admin/assinantes/$orgId", params: { orgId: r.id } })}
                  >
                    <td className="px-4 py-3">
                      <Link to="/admin/assinantes/$orgId" params={{ orgId: r.id }} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                        {r.name}
                      </Link>
                      {r.id !== "2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f" && (
                        <Link to="/admin/assinantes/$orgId" params={{ orgId: r.id }} hash="excluir-assinante"
                          aria-label={`Excluir assinante ${r.name}`} onClick={(e) => e.stopPropagation()}
                          className="mt-1 flex w-fit items-center gap-1 whitespace-nowrap py-1 text-xs text-destructive hover:underline">
                          <Trash2 className="size-3.5" /> Excluir assinante
                        </Link>
                      )}
                      <p className="text-xs text-muted-foreground">{r.responsible || r.email || "—"}</p>
                    </td>
                    <td className="px-3 py-3"><StateBadge state={r.state} /></td>
                    <td className="px-3 py-3">
                      <p>{planLabel(r.plan) ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">
                        {`${brl(r.monthly)}/mês`}
                        {r.contract ? " · contrato" : r.viaAsaas ? " · Asaas" : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {r.users}
                      {r.contractedUsers ? <span className="text-muted-foreground">/{r.contractedUsers}</span> : null}
                    </td>
                    <td className="px-3 py-3"><ModuleChips codes={r.modules} /></td>
                    <td className="min-w-[120px] px-3 py-3">
                      <p className="text-xs tabular-nums">{mb(r.databaseMb)} <span className="text-muted-foreground">de {mb(r.databaseLimitMb)}</span></p>
                      <UsageBar used={r.databaseMb} limit={r.databaseLimitMb} className="mt-1" />
                    </td>
                    <td className="min-w-[110px] px-3 py-3">
                      {r.aiQuota === null ? (
                        <span className="text-xs text-muted-foreground">Não contratado</span>
                      ) : (
                        <>
                          <p className="text-xs tabular-nums">{r.aiUsed} <span className="text-muted-foreground">de {r.aiQuota}</span></p>
                          <UsageBar used={r.aiUsed} limit={r.aiQuota} className="mt-1" />
                        </>
                      )}
                    </td>
                    <td className="pr-3"><ChevronRight className="h-4 w-4 text-muted-foreground" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Building2; label: string; value: string }) {
  return (
    <Card className="rounded-2xl p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="h-4 w-4" />
        <span className="text-xs">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
    </Card>
  );
}
