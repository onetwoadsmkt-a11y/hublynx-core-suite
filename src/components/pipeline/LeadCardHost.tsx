import { useEffect, useSyncExternalStore } from "react";
import { useRouterState } from "@tanstack/react-router";
import { leadCardHref, readLeadParam, writeLeadParam } from "@/lib/persist/lead-url";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { listPipelineTags } from "@/lib/pipeline/tags.functions";
import { lazy, Suspense, useState } from "react";

// O card do lead (com editor, agendamentos, arquivos…) é pesado: só baixa quando um lead
// é aberto fora do Pipeline. Antes ia junto na abertura de qualquer tela do sistema.
const LeadDrawer = lazy(() => import("./LeadDrawer").then((m) => ({ default: m.LeadDrawer })));
const WinLeadDialog = lazy(() => import("./WinLeadDialog").then((m) => ({ default: m.WinLeadDialog })));
import type { Lead } from "./types";
import { cn } from "@/lib/utils";

// Estado global mínimo: qual lead está aberto por cima da tela atual.
let openLeadId: string | null = null;
const listeners = new Set<() => void>();
function setOpenLead(id: string | null) {
  openLeadId = id;
  // fica na URL: recarregar a página reabre o card
  writeLeadParam(id);
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Abre o cartão do lead (o mesmo do Pipeline) sem sair da tela atual. */
export function openLeadCard(leadId: string) {
  setOpenLead(leadId);
}

/** Nome do lead como link que abre o cartão dele (Ctrl/⌘ ou botão do meio: em outra aba). */
export function LeadLink({
  leadId, name, className, prefix = "Lead · ",
}: { leadId: string; name: string; className?: string; prefix?: string }) {
  return (
    <a
      href={leadCardHref(leadId)}
      onClick={(e) => {
        e.stopPropagation();
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return; // nova aba/janela
        e.preventDefault();
        openLeadCard(leadId);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={cn("inline-flex min-w-0 items-center truncate text-primary underline-offset-2 hover:underline", className)}
      title={`Abrir cartão do lead ${name} (Ctrl+clique abre em outra aba)`}
    >
      <span className="truncate">{prefix}{name}</span>
    </a>
  );
}

/** Botão "Abrir lead": abre o cartão do lead por cima da tela (fecha antes o que pedir). */
export function OpenLeadButton({
  leadId,
  className,
  size = "sm",
  label = "Abrir lead",
  onBeforeOpen,
}: {
  leadId: string;
  className?: string;
  size?: "sm" | "xs";
  label?: string;
  onBeforeOpen?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onBeforeOpen?.();
        // deixa o diálogo/painel atual fechar antes de abrir o cartão
        setTimeout(() => openLeadCard(leadId), onBeforeOpen ? 60 : 0);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 font-semibold text-amber-900 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200",
        size === "xs" ? "h-6 px-1.5 text-[10px]" : "h-8 px-2.5 text-xs",
        className,
      )}
      title="Abrir o cartão do lead"
    >
      <svg viewBox="0 0 24 24" className={size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
      </svg>
      {label}
    </button>
  );
}

/** Montado uma vez no AppShell. */
export function LeadCardHost() {
  const leadId = useSyncExternalStore(subscribe, () => openLeadId, () => null);
  const navigate = useNavigate();
  const href = useRouterState({ select: (st) => st.location.href });
  // Recarregou a página com ?lead= → reabre o card (no Pipeline quem reabre é a própria tela).
  useEffect(() => {
    const id = readLeadParam();
    if (id && !window.location.pathname.startsWith("/pipeline")) setOpenLead(id);
  }, []);
  // O roteador reescreve a URL ao navegar: mantém ?lead= enquanto o card estiver aberto.
  useEffect(() => {
    if (openLeadId) writeLeadParam(openLeadId);
  }, [href]);
  const tagsFn = useServerFn(listPipelineTags);

  const { data: lead } = useQuery({
    queryKey: ["lead-card", leadId],
    queryFn: async () => {
      const { data, error } = await supabase.from("leads").select("*").eq("id", leadId!).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Lead | null;
    },
    enabled: !!leadId,
    staleTime: 30_000,
  });

  const { data: stage } = useQuery({
    queryKey: ["lead-card-stage", lead?.stage_id],
    queryFn: async () => {
      const { data } = await supabase.from("pipeline_stages").select("*").eq("id", lead!.stage_id!).maybeSingle();
      return data ?? null;
    },
    enabled: !!lead?.stage_id,
    staleTime: 60_000,
  });

  const pipelineId = (stage as any)?.pipeline_id as string | undefined;
  const { data: tagsData } = useQuery({
    queryKey: ["pipeline-tags", pipelineId ?? "none"],
    queryFn: () => tagsFn({ data: { pipelineId: pipelineId! } }),
    enabled: !!pipelineId,
    staleTime: 60_000,
  });
  const tags = (tagsData?.tags ?? []).filter((t: any) => t.active !== false);
  const [winLead, setWinLead] = useState<Lead | null>(null);

  if (!leadId && !winLead) return null;
  return (
    <Suspense fallback={null}>
    {winLead && <WinLeadDialog lead={winLead} onOpenChange={(v) => !v && setWinLead(null)} />}
    <LeadDrawer
      lead={leadId && lead ? lead : null}
      stages={stage ? [stage as any] : []}
      tags={tags as any}
      onOpenChange={(v) => { if (!v) setOpenLead(null); }}
      onEdit={() => { setOpenLead(null); navigate({ to: "/pipeline" }); }}
      onWin={(l) => setWinLead(l)}
    />
    </Suspense>
  );
}
