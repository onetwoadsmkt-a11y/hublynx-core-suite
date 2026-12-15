import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getPriceConfig, savePriceConfig } from "@/lib/platform/subscribers.functions";
import { computeBill, PRICE_KEYS, type PriceTable } from "@/lib/billing/pricing";
import { brl, dateTimeBR } from "@/components/admin/subscriber-ui";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/admin/planos")({
  head: () => ({ meta: [{ title: "Configuração de planos — Central Administrativa" }] }),
  component: PlansPage,
});

type Form = Record<
  "core" | "coreAnnualMonthly" | "includedFullUsers" | "extraFullUser" | "projectUser" | "userCap" | "aiIncluded" | "ai1Quota" | "ai1Price" | "ai2Quota" | "ai2Price",
  string
>;

const toForm = (p: PriceTable): Form => ({
  core: String(p.core),
  coreAnnualMonthly: String(p.coreAnnualMonthly),
  includedFullUsers: String(p.includedFullUsers),
  extraFullUser: String(p.extraFullUser),
  projectUser: String(p.projectUser),
  userCap: String(p.userCap),
  aiIncluded: String(p.aiIncluded),
  ai1Quota: String(p.aiPacks[0]?.quota ?? 300),
  ai1Price: String(p.aiPacks[0]?.price ?? 0),
  ai2Quota: String(p.aiPacks[1]?.quota ?? 1000),
  ai2Price: String(p.aiPacks[1]?.price ?? 0),
});
const num = (v: string) => Number(String(v).replace(",", ".")) || 0;
const toTable = (f: Form): PriceTable => ({
  core: num(f.core),
  coreAnnualMonthly: num(f.coreAnnualMonthly),
  includedFullUsers: Math.round(num(f.includedFullUsers)),
  extraFullUser: num(f.extraFullUser),
  projectUser: num(f.projectUser),
  userCap: Math.round(num(f.userCap)),
  aiIncluded: Math.round(num(f.aiIncluded)),
  aiPacks: [
    { quota: Math.round(num(f.ai1Quota)), price: num(f.ai1Price) },
    { quota: Math.round(num(f.ai2Quota)), price: num(f.ai2Price) },
  ],
});

const LABEL: Record<string, string> = {
  [PRICE_KEYS.core]: "Plano Core mensal",
  [PRICE_KEYS.coreAnnualMonthly]: "Plano Core anual (por mês)",
  [PRICE_KEYS.includedFullUsers]: "Usuários completos incluídos",
  [PRICE_KEYS.extraFullUser]: "Usuário completo adicional",
  [PRICE_KEYS.projectUser]: "Usuário de projeto",
  [PRICE_KEYS.userCap]: "Teto de usuários cobrados",
  [PRICE_KEYS.aiIncluded]: "Análises de IA incluídas",
  [PRICE_KEYS.ai1Quota]: "Pacote 1 de IA (análises)",
  [PRICE_KEYS.ai1Price]: "Pacote 1 de IA (valor)",
  [PRICE_KEYS.ai2Quota]: "Pacote 2 de IA (análises)",
  [PRICE_KEYS.ai2Price]: "Pacote 2 de IA (valor)",
};

function PlansPage() {
  const fn = useServerFn(getPriceConfig);
  const save = useServerFn(savePriceConfig);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["price-config"], queryFn: () => fn() });
  const [f, setF] = useState<Form | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (data && !f) setF(toForm(data.prices));
  }, [data, f]);
  const table = f ? toTable(f) : null;
  const example = useMemo(
    () => (table ? computeBill({ full: 4, project: 3, portal: 5, ai: { quota: table.aiIncluded, price: 0, active: true, freeUntil: null }, today: "2026-12-15", prices: table }) : null),
    [table],
  );
  const m = useMutation({
    mutationFn: () => save({ data: { ...(table ? { ...toFlat(table) } : ({} as never)), note: note.trim() || undefined } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["price-config"] });
      qc.invalidateQueries({ queryKey: ["subscriber-hub"] });
      toast.success(r.changed ? `${r.changed} valor(es) atualizado(s)` : "Nada mudou");
      setNote("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || !f || !table) return <p className="text-sm text-muted-foreground">Carregando os planos…</p>;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Configuração de planos</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Preços e limites do Core Suite. É o que aparece para o cliente em Administração › Assinatura e o que a Central usa para calcular a mensalidade.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="rounded-2xl p-5">
            <h2 className="font-semibold">Plano Core</h2>
            <p className="text-sm text-muted-foreground">Inclui CRM, Formulários, Projetos, Agenda e portal do cliente.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <F label="Mensal (R$/mês)"><Input inputMode="decimal" value={f.core} onChange={set("core")} /></F>
              <F label="Anual (R$ por mês)"><Input inputMode="decimal" value={f.coreAnnualMonthly} onChange={set("coreAnnualMonthly")} /></F>
            </div>
          </Card>

          <Card className="rounded-2xl p-5">
            <h2 className="font-semibold">Usuários</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <F label="Usuários completos incluídos"><Input inputMode="numeric" value={f.includedFullUsers} onChange={set("includedFullUsers")} /></F>
              <F label="Usuário completo adicional (R$/mês)"><Input inputMode="decimal" value={f.extraFullUser} onChange={set("extraFullUser")} /></F>
              <F label="Usuário de projeto (R$/mês)"><Input inputMode="decimal" value={f.projectUser} onChange={set("projectUser")} /></F>
              <F label="Teto de usuários cobrados"><Input inputMode="numeric" value={f.userCap} onChange={set("userCap")} /></F>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Cliente no portal é sempre grátis.</p>
          </Card>

          <Card className="rounded-2xl p-5">
            <h2 className="font-semibold">Core AI</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <F label="Análises incluídas no plano"><Input inputMode="numeric" value={f.aiIncluded} onChange={set("aiIncluded")} /></F>
              <F label="Pacote 1: análises"><Input inputMode="numeric" value={f.ai1Quota} onChange={set("ai1Quota")} /></F>
              <F label="Pacote 1: R$/mês"><Input inputMode="decimal" value={f.ai1Price} onChange={set("ai1Price")} /></F>
              <div className="hidden sm:block" />
              <F label="Pacote 2: análises"><Input inputMode="numeric" value={f.ai2Quota} onChange={set("ai2Quota")} /></F>
              <F label="Pacote 2: R$/mês"><Input inputMode="decimal" value={f.ai2Price} onChange={set("ai2Price")} /></F>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Atendimento aparece para o cliente como “Em breve”.</p>
          </Card>

          <Card className="rounded-2xl p-5">
            <div className="flex flex-wrap items-end gap-3">
              <F label="Motivo da mudança (opcional)" className="min-w-[240px] flex-1"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: reajuste 2027" /></F>
              <Button disabled={m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Salvando…" : "Salvar planos"}</Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Contratos com condições próprias (ex.: Valesafe) não mudam. A cobrança automática do Asaas continua em R$ 169,90 / R$ 1.699,00 até ser ligada a esta tabela.
            </p>
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="rounded-2xl p-5">
            <h2 className="font-semibold">Como aparece para o cliente</h2>
            <p className="text-xs text-muted-foreground">Exemplo: 4 completos, 3 de projeto, 5 no portal.</p>
            <ul className="mt-3 divide-y text-sm">
              {example?.lines.map((l) => (
                <li key={l.key} className="flex justify-between gap-3 py-2">
                  <span>
                    <span className="font-medium">{l.label}</span>
                    <span className="block text-xs text-muted-foreground">{l.detail}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{l.free && l.amount === 0 && l.key !== "base" ? "Grátis" : brl(l.amount)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex justify-between border-t pt-2 font-semibold">
              <span>Total por mês</span>
              <span className="tabular-nums">{brl(example?.total ?? 0)}</span>
            </div>
          </Card>

          <Card className="rounded-2xl p-5">
            <h2 className="font-semibold">Últimas mudanças</h2>
            {data?.history.length ? (
              <ul className="mt-2 space-y-1.5 text-xs">
                {data.history.slice(0, 12).map((h, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span>{LABEL[h.key] ?? h.key}: <strong>{h.value.toLocaleString("pt-BR")}</strong>{h.note ? ` · ${h.note}` : ""}</span>
                    <span className="shrink-0 text-muted-foreground">{dateTimeBR(h.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">Usando a tabela padrão (nenhuma mudança salva).</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function toFlat(t: PriceTable) {
  return {
    core: t.core,
    coreAnnualMonthly: t.coreAnnualMonthly,
    includedFullUsers: t.includedFullUsers,
    extraFullUser: t.extraFullUser,
    projectUser: t.projectUser,
    userCap: t.userCap,
    aiIncluded: t.aiIncluded,
    ai1Quota: t.aiPacks[0]!.quota,
    ai1Price: t.aiPacks[0]!.price,
    ai2Quota: t.aiPacks[1]!.quota,
    ai2Price: t.aiPacks[1]!.price,
  };
}

function F({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
