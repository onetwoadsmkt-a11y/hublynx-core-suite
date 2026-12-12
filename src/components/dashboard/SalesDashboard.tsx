import { LeadJourneyButton } from "@/components/pipeline/LeadJourneyButton";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { lazy, Suspense } from "react";

// Gráfico (recharts, ~100 KB) baixa depois do resto do painel — o Dashboard abre mais rápido no celular.
const WeeklyChart = lazy(() => import("./WeeklyChart"));
import { ArrowRight, CalendarRange, FileDown, Filter, LayoutGrid, Loader2, RefreshCw, Target } from "lucide-react";

import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { leadScoreTone } from "@/components/pipeline/LeadCard";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useBrandPalette } from "@/hooks/useBrandPalette";
import { dashboardReportData } from "@/lib/dashboard/report.functions";
import { pipelineDashboard } from "@/lib/pipeline/dashboard.functions";
import { classifyStage, computeFunnel, countByTag } from "@/lib/pipeline/funnel";
import { maskBRL, useValuesUnlocked } from "@/lib/security/value-lock";
import { cn } from "@/lib/utils";
import { computeGoalFunnel, DEFAULT_GOALS, stageRole, STEPS, STEP_LABEL } from "@/lib/pipeline/funnel-goals";
import { FunnelDashboard } from "./FunnelDashboard";
import { FunnelGoalsDialog } from "./FunnelGoalsDialog";

type View = "padrao" | "funil";
const VIEW_KEY = "core_dashboard_view_bi_v1";
const readView = (): View => {
  try { return typeof window !== "undefined" && window.localStorage.getItem(VIEW_KEY) === "padrao" ? "padrao" : "funil"; } catch { return "funil"; }
};

type Preset = 7 | 30 | 90 | "all" | "custom";
const PRESET_KEY = "core_dashboard_preset";
const readStored = (k: string) => {
  try { return typeof window !== "undefined" ? window.localStorage.getItem(k) : null; } catch { return null; }
};
const writeStored = (k: string, v: string) => {
  try { window.localStorage.setItem(k, v); } catch { /* sem armazenamento: vale só nesta sessão */ }
};
const readPreset = (): Preset => {
  const v = readStored(PRESET_KEY);
  return v === "all" ? "all" : v === "7" ? 7 : v === "90" ? 90 : 30;
};
const ALL_FROM = "2000-01-01";

const DAY = 86_400_000;
const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const brShort = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const brLong = (s: string) =>
  new Date(`${s}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "");
const startOf = (s: string) => new Date(`${s}T00:00:00`).getTime();
const endOf = (s: string) => new Date(`${s}T23:59:59.999`).getTime();
const money = (v: number) => maskBRL(v, { notation: "compact", maximumFractionDigits: 1 });
const pct1 = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
const fmtPct = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

function presetRange(days: number) {
  const end = new Date();
  const start = new Date(end.getTime() - (days - 1) * DAY);
  return { from: isoDay(start), to: isoDay(end) };
}

/** Mesmo número de dias imediatamente antes do período (igual ao servidor). */
function previousRange(from: string, to: string) {
  const days = Math.max(1, Math.round((startOf(to) - startOf(from)) / DAY) + 1);
  const prevEnd = new Date(startOf(from) - DAY);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * DAY);
  return { from: isoDay(prevStart), to: isoDay(prevEnd), days };
}

/** Dashboard comercial: conversão, resultado, crescimento, kanban, tags, classificação e origem. */
export function SalesDashboard() {
  const navigate = useNavigate();
  useValuesUnlocked(); // re-renderiza quando os valores são exibidos/ocultados
  const dashFn = useServerFn(pipelineDashboard);
  const { activeOrganizationId, activeOrganization, brand, isLoading: wsLoading } = useWorkspace();
  const palette = useBrandPalette();
  const [exporting, setExporting] = useState(false);
  const fetchReport = useServerFn(dashboardReportData);

  // Abre sempre na visão geral (todos os pipelines); o pipeline escolhido vale enquanto a tela está aberta.
  const [pipelineId, setPipelineId] = useState<string>("all");
  const [preset, setPreset] = useState<Preset>(readPreset);
  const [range, setRange] = useState(() => (preset === "all" ? { from: ALL_FROM, to: isoDay(new Date()) } : presetRange(preset === "custom" ? 30 : preset)));
  const allTime = preset === "all";
  const [draft, setDraft] = useState(range);
  const [customOpen, setCustomOpen] = useState(false);
  const { from, to } = range;
  const [view, setViewState] = useState<View>(readView);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [cohortMode,setCohortMode]=useState<"acquisition"|"movement"|"position">("acquisition");
  const [grouping,setGrouping]=useState<"day"|"week"|"month">("day");
  const [biSource,setBiSource]=useState("all");
  const [biQualification,setBiQualification]=useState("all");
  const [selectedBucket,setSelectedBucket]=useState("all");
  const [detail,setDetail]=useState<{label:string;ids:string[]}|null>(null);
  const setView = (v: View) => {
    setViewState(v);
    try { window.localStorage.setItem(VIEW_KEY, v); } catch { /* sem armazenamento: vale só nesta sessão */ }
  };

  // Situação atual: recarrega sozinho a cada minuto e ao voltar para a aba.
  const { data: baseData, isLoading, isFetching: baseFetching, dataUpdatedAt, refetch: refetchBase } = useQuery({
    queryKey: ["comercial-dashboard", pipelineId, allTime ? "all" : from, allTime ? "all" : to, activeOrganizationId ?? "none"],
    queryFn: () =>
      dashFn({
        data: {
          pipelineId,
          includeHistory: false,
          ...(allTime ? {} : { from, to }),
          ...(activeOrganizationId ? { organizationId: activeOrganizationId } : {}),
        },
      }),
    staleTime: 300_000,
    refetchInterval: 300_000,
    refetchOnWindowFocus: false,
    enabled: !wsLoading,
  });

  const history = useQuery({
    queryKey: ["comercial-dashboard-history", pipelineId, allTime ? "all" : from, allTime ? "all" : to, activeOrganizationId ?? "none"],
    queryFn: () => dashFn({data:{pipelineId,includeHistory:true,...(allTime?{}:{from,to}),...(activeOrganizationId?{organizationId:activeOrganizationId}:{})}}),
    enabled: !!baseData && view==="funil" && !wsLoading,
    staleTime:300_000,
    refetchInterval:300_000,
    refetchOnWindowFocus:false,
  });
  const data = view==="funil" && history.data ? history.data : baseData;
  const isFetching = baseFetching || (view==="funil" && history.isFetching);
  const refetch = () => {void refetchBase();if(view==="funil")void history.refetch();};

  const pipelines = data?.pipelines ?? [];
  const current = data?.pipeline ?? null;
  const isAll = !!data?.allPipelines;
  const pipeName = new Map(pipelines.map((p) => [p.id, p.name]));
  const prevRange = previousRange(from, to);
  const updatedAt = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : null;

  const metrics = useMemo(() => {
    const stages = data?.stages ?? [];
    const leads = data?.leads ?? [];
    const previousLeads = data?.previousLeads ?? [];
    const allLeads = data?.allLeads ?? [];
    const winEvents = data?.winEvents ?? [];
    const tags = (data?.tags ?? []).filter((t) => t.active !== false);

    const kindById = new Map(stages.map((s) => [s.id, classifyStage(s)]));
    const isWon = (stageId: string | null) => !!stageId && kindById.get(stageId) === "ganho";
    const isClosed = (stageId: string | null) => {
      const k = stageId ? kindById.get(stageId) : undefined;
      return k === "ganho" || k === "perdido" || k === "nutricao";
    };

    const opts = { tags, mode: "both" as const };
    const m = computeFunnel(stages, leads, opts);
    const prev = computeFunnel(stages, allTime ? [] : previousLeads, opts);
    const conv = pct1(m.ganhos, m.leads);
    const prevConv = pct1(prev.ganhos, prev.leads);

    // Data do ganho: última entrada numa etapa de ganho; sem histórico, conversão/atualização.
    const lastWin = new Map<string, number>();
    for (const e of winEvents) lastWin.set(e.lead_id, new Date(e.created_at).getTime());
    const won = allLeads
      .filter((l) => isWon(l.stage_id))
      .map((l) => ({
        at: lastWin.get(l.id) ?? new Date(l.converted_at ?? l.updated_at ?? l.created_at).getTime(),
        value: Number(l.value ?? 0),
      }));
    const closedIn = (a: number, b: number) => {
      const rows = won.filter((w) => w.at >= a && w.at <= b);
      return { count: rows.length, value: rows.reduce((acc, w) => acc + w.value, 0) };
    };
    const closed = closedIn(startOf(from), endOf(to));
    const prevClosed = closedIn(startOf(prevRange.from), endOf(prevRange.to));

    const open = allLeads.filter((l) => !isClosed(l.stage_id));
    const openValue = open.reduce((acc, l) => acc + Number(l.value ?? 0), 0);

    // Evolução: 12 janelas de 7 dias terminando hoje.
    const todayEnd = endOf(isoDay(new Date()));
    const weeks = Array.from({ length: 12 }, (_, i) => {
      const end = todayEnd - (11 - i) * 7 * DAY;
      const start = end - 7 * DAY;
      const leadsN = allLeads.filter((l) => {
        const t = new Date(l.created_at).getTime();
        return t > start && t <= end;
      }).length;
      const ganhosN = won.filter((w) => w.at > start && w.at <= end).length;
      return {
        label: i === 11 ? "Atual" : brShort(new Date(start + DAY)),
        periodo: `${brShort(new Date(start + DAY))} a ${brShort(new Date(end))}`,
        leads: leadsN,
        ganhos: ganhosN,
      };
    });
    const sum = (a: typeof weeks) => a.reduce((acc, w) => acc + w.leads, 0);
    const last4 = sum(weeks.slice(8));
    const prev4 = sum(weeks.slice(4, 8));

    // Kanban (estado atual, sem filtro de data)
    const byStage = new Map<string, { count: number; total: number; periodo: number }>();
    for (const l of allLeads) {
      const key = l.stage_id ?? "sem-etapa";
      const acc = byStage.get(key) ?? { count: 0, total: 0, periodo: 0 };
      acc.count += 1;
      acc.total += Number(l.value ?? 0);
      byStage.set(key, acc);
    }
    for (const l of leads) {
      const acc = byStage.get(l.stage_id ?? "sem-etapa");
      if (acc) acc.periodo += 1;
    }

    const tagRows = countByTag(leads, tags)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    // Classificação do lead scoring (formulários)
    const classes = { hot: { n: 0, won: 0 }, warm: { n: 0, won: 0 }, cold: { n: 0, won: 0 }, nutrition: { n: 0, won: 0 } };
    for (const l of leads) {
      const tone = leadScoreTone(l.lead_classification);
      if (tone === "neutral") continue;
      classes[tone].n += 1;
      if (isWon(l.stage_id)) classes[tone].won += 1;
    }
    const classified = classes.hot.n + classes.warm.n + classes.cold.n + classes.nutrition.n;

    // Origem
    const sources = new Map<string, { n: number; won: number }>();
    for (const l of leads) {
      const key = l.source?.trim() || "Sem origem";
      const acc = sources.get(key) ?? { n: 0, won: 0 };
      acc.n += 1;
      if (isWon(l.stage_id)) acc.won += 1;
      sources.set(key, acc);
    }
    const sourceRows = [...sources.entries()]
      .map(([name, v]) => ({ name, ...v, conv: pct1(v.won, v.n) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 6);
    const bestSource = sourceRows.filter((s) => s.n >= 5 && s.won > 0).sort((a, b) => b.conv - a.conv)[0]?.name;

    return {
      stages, m, prev, conv, prevConv, closed, prevClosed, open, openValue, total: allLeads.length,
      weeks, last4, prev4, byStage, tagRows, hasTags: tags.length > 0, classes, classified, sourceRows, bestSource,
    };
  }, [data, from, to, prevRange.from, prevRange.to, allTime]);

  const goals = data?.goals ?? DEFAULT_GOALS;
  const goalFunnel = useMemo(() => {
    const stages = data?.stages ?? [];
    const opts = { tags: data?.tags ?? [], history: data?.stageHistory ?? {} };
    return {
      cur: computeGoalFunnel(stages, data?.leads ?? [], goals, opts),
      prev: computeGoalFunnel(stages, data?.previousLeads ?? [], goals, opts),
    };
  }, [data, goals]);

  // Relatório em PDF com os mesmos números da tela, nas cores da empresa.
  const exportPdf = async () => {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const { buildDashboardPdf, safeHex } = await import("@/lib/dashboard/dashboard-pdf");
      const x = metrics;
      const growth = x.prev4 > 0 ? Math.round(((x.last4 - x.prev4) / x.prev4) * 100) : null;
      const kindOf = (s: { name: string; is_won?: boolean | null; is_lost?: boolean | null }) => {
        const k = classifyStage(s as never);
        return k === "ganho" || k === "perdido" || k === "nutricao" ? k : ("aberta" as const);
      };
      const groups = new Map<string, typeof x.stages>();
      for (const st of x.stages) {
        const pid = isAll && pipelines.length > 1 ? (st as { pipeline_id?: string }).pipeline_id ?? "one" : "one";
        (groups.get(pid) ?? groups.set(pid, []).get(pid)!).push(st);
      }
      const hotRate = pct1(x.classes.hot.won, x.classes.hot.n);
      const coldRate = pct1(x.classes.cold.won, x.classes.cold.n);
      // Relatório completo: histórico da jornada, tempos, listas de leads e análise.
      const report = await buildReportSection({
        fetchReport, organizationId: activeOrganizationId ?? undefined, stages: x.stages, isAll, pipeName,
        tags: data.tags ?? [], from: allTime ? null : from, to: allTime ? null : to, money, palettePrimary: palette.primary,
        metrics: { leads: x.m.leads, prevLeads: allTime ? null : x.prev.leads, conv: x.conv / 100, prevConv: allTime ? null : x.prevConv / 100, bestSource: x.sourceRows.length > 1 ? x.bestSource : null, allTime },
        goal: goalFunnel.cur,
        goalTitle: isAll ? "Funil por objetivo (todos os pipelines)" : "Funil por objetivo",
      }).catch((e) => {
        toast.warning(`Relatório gerado sem a parte detalhada: ${(e as Error).message}`);
        return null;
      });
      const model = {
        orgName: activeOrganization?.name ?? "Empresa",
        periodText: allTime ? "Situação atual · todo o período" : `${brLong(from)} a ${brLong(to)} · comparado aos ${prevRange.days} dias anteriores`,
        pipelineText: isAll ? "Todos os pipelines" : current?.name ?? "",
        generatedAt: new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " às"),
        kpis: [
          {
            label: allTime ? "Leads no pipeline" : "Leads novos",
            value: String(x.m.leads),
            delta: allTime ? null : changeBadge(x.m.leads, x.prev.leads),
            hint: allTime ? "todos os leads, em qualquer etapa" : `vs. ${x.prev.leads} no período anterior`,
            spark: x.weeks.map((w) => w.leads),
          },
          {
            label: "Taxa de conversão",
            value: fmtPct(x.conv),
            delta: allTime ? null : ppBadge(x.conv, x.prevConv, x.m.leads + x.prev.leads > 0),
            hint: allTime ? "ganhos ÷ todos os leads" : "ganhos ÷ leads do período",
            spark: x.weeks.map((w) => (w.leads ? w.ganhos / w.leads : 0)),
          },
          {
            label: "Negócios ganhos",
            value: String(x.closed.count),
            extra: x.closed.value > 0 ? money(x.closed.value) : undefined,
            delta: allTime ? null : changeBadge(x.closed.count, x.prevClosed.count),
            hint: allTime ? "em etapas de ganho" : `vs. ${x.prevClosed.count} no período anterior`,
            spark: x.weeks.map((w) => w.ganhos),
          },
        ],
        negotiation: { value: money(x.openValue), leads: x.open.length },
        evolution: {
          subtitle: growth === null
            ? "Leads novos e ganhos por semana · últimas 12 semanas"
            : `Últimas 4 semanas: ${x.last4} leads, ${growth >= 0 ? "+" : ""}${growth}% vs. as 4 anteriores`,
          weeks: x.weeks.map((w) => ({ label: w.label, leads: w.leads, ganhos: w.ganhos })),
        },
        funnel: [
          { label: "Leads", value: x.m.leads },
          { label: "Conectados", value: x.m.conectados },
          { label: "Reunião agendada", value: x.m.agendadas },
          { label: "Reunião realizada", value: x.m.realizadas },
          { label: "Proposta enviada", value: x.m.cof },
          { label: "Ganhos", value: x.m.ganhos },
        ],
        conversion: fmtPct(x.conv),
        kanban: {
          subtitle: `${x.total} leads ${isAll && pipelines.length > 1 ? `em ${pipelines.length} pipelines` : "no pipeline"} · ${x.open.length} em aberto · ${money(x.openValue)} em negociação`,
          groups: [...groups.entries()].map(([pid, list]) => {
            const rows = list.map((s) => ({ s, kind: kindOf(s), agg: x.byStage.get(s.id) ?? { count: 0, total: 0, periodo: 0 } }));
            const gTotal = rows.reduce((a, r) => a + r.agg.count, 0);
            const neg = rows.filter((r) => r.kind === "aberta").reduce((a, r) => a + r.agg.total, 0);
            return {
              name: pid === "one" ? null : pipeName.get(pid) ?? "Pipeline",
              subtitle: pid === "one" ? undefined : `${gTotal} leads · ${money(neg)} em negociação`,
              stages: rows.map(({ s, kind, agg }) => ({
                name: s.name,
                color: safeHex(s.color, "#94A3B8"),
                count: agg.count,
                kind,
                amount: kind === "perdido" && gTotal ? `${Math.round((agg.count / gTotal) * 100)}% dos leads` : money(agg.total),
                foot: kind !== "aberta" ? "etapa final"
                  : allTime ? (gTotal ? `${Math.round((agg.count / gTotal) * 100)}% do pipeline` : "—")
                  : agg.periodo ? `+${agg.periodo} no período` : "— no período",
              })),
            };
          }),
        },
        tags: {
          subtitle: `% dos ${x.m.leads} leads do período`,
          empty: "Nenhuma tag configurada. Configure em Pipeline > Configurações > Tags de conversão.",
          rows: x.hasTags
            ? x.tagRows.map((t) => ({ name: t.name, color: safeHex(t.color, palette.primary), count: t.count, pct: x.m.leads ? Math.round((t.count / x.m.leads) * 100) : 0 }))
            : [],
        },
        classes: {
          subtitle: x.classified ? `Lead scoring dos formulários · ${x.classified} classificados` : "Sem leads classificados no período",
          rows: ([
            ["hot", "Quente", "#E0452E"], ["warm", "Morno", "#D98A12"], ["cold", "Frio", "#4A6A86"], ["nutrition", "Nutrição", "#7C4DCC"],
          ] as const)
            .filter(([k]) => k !== "nutrition" || x.classes.nutrition.n > 0)
            .map(([k, label, color]) => ({ label, color, n: x.classes[k].n, won: x.classes[k].won })),
          note: hotRate > 0
            ? coldRate > 0 ? `Leads quentes convertem ${Math.round(hotRate / coldRate)}× mais que os frios.` : `${Math.round(hotRate)}% dos leads quentes viraram negócio.`
            : undefined,
        },
        sources: { rows: x.sourceRows.map((s) => ({ name: s.name, n: s.n, conv: fmtPct(s.conv), best: s.name === x.bestSource })) },
        report,
      };
      const logo = brand?.logoUrl ? await logoJpeg(brand.logoUrl) : null;
      const bytes = buildDashboardPdf(model, { primary: safeHex(palette.primary, "#00D084"), ink: safeHex(palette.ink, "#0a2557"), logo });
      const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
      const name = `dashboard-${slug(model.pipelineText || "geral")}-${allTime ? "todo-periodo" : `${from}_a_${to}`}.pdf`;
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      toast.error(`Não foi possível gerar o PDF: ${(e as Error).message}`);
    } finally {
      setExporting(false);
    }
  };

  const choosePreset = (p: Preset) => {
    if (p === "custom") return;
    setPreset(p);
    writeStored(PRESET_KEY, String(p));
    setRange(p === "all" ? { from: ALL_FROM, to: isoDay(new Date()) } : presetRange(p));
  };

  const header = (
    <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <p className="truncate text-xs font-bold uppercase tracking-widest text-muted-foreground">
          {activeOrganization?.name ?? "Comercial"}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Dashboard</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <span>
            {isAll && pipelines.length > 1 ? "Todos os pipelines · " : ""}
            {allTime ? "Situação atual · todo o período" : `${brLong(from)} a ${brLong(to)} · comparado aos ${prevRange.days} dias anteriores`}
          </span>
          {updatedAt && (
            <button
              type="button"
              onClick={() => refetch()}
              className="inline-flex items-center gap-1 text-xs font-semibold hover:text-foreground"
              aria-label="Atualizar agora"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
              Atualizado às {updatedAt}
            </button>
          )}
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
        <div className="flex gap-2">
          <div role="group" aria-label="Visão do dashboard" className="flex flex-1 gap-1 rounded-xl bg-muted p-1 sm:flex-none">
            {([["padrao", "Padrão", LayoutGrid], ["funil", "Sales BI", Filter]] as const).map(([v, l, Icon]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn(
                  "flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold text-muted-foreground transition-colors sm:flex-none",
                  view === v && "bg-card text-foreground shadow-sm",
                )}
              >
                <Icon className="h-4 w-4" /> {l}
              </button>
            ))}
          </div>
          {current && (
            <Button
              variant="outline"
              className="h-11 rounded-xl bg-card"
              onClick={exportPdf}
              disabled={exporting || !data}
              title="Baixar o relatório do Dashboard em PDF"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              <span className="hidden sm:inline">Exportar PDF</span>
              <span className="sm:hidden">PDF</span>
            </Button>
          )}
          {current && !isAll && (
            <Button variant="outline" className="h-11 rounded-xl bg-card" onClick={() => setGoalsOpen(true)}>
              <Target className="h-4 w-4" /> Objetivos
            </Button>
          )}
        </div>
        {pipelines.length > 1 && (
          <Select value={isAll ? "all" : current?.id ?? "all"} onValueChange={setPipelineId}>
            <SelectTrigger className="h-10 w-full rounded-xl bg-card sm:w-[220px]" aria-label="Pipeline">
              <SelectValue placeholder="Pipeline" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                Todos os pipelines <span className="text-muted-foreground">· {pipelines.reduce((a, p) => a + p.leads, 0)}</span>
              </SelectItem>
              {pipelines.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} <span className="text-muted-foreground">· {p.leads}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <div role="group" aria-label="Período" className="flex gap-1 rounded-xl bg-muted p-1">
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={preset === d}
              onClick={() => choosePreset(d)}
              className={cn(
                "h-9 flex-1 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold text-muted-foreground transition-colors sm:flex-none",
                preset === d && "bg-card text-foreground shadow-sm",
              )}
            >
              {d} dias
            </button>
          ))}
          <button
            type="button"
            aria-pressed={preset === "all"}
            onClick={() => choosePreset("all")}
            className={cn(
              "h-9 flex-1 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold text-muted-foreground transition-colors sm:flex-none",
              preset === "all" && "bg-card text-foreground shadow-sm",
            )}
          >
            Tudo
          </button>
          <Popover open={customOpen} onOpenChange={(o) => { setCustomOpen(o); if (o) setDraft(range); }}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-pressed={preset === "custom"}
                aria-label="Período personalizado"
                className={cn(
                  "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold text-muted-foreground transition-colors",
                  preset === "custom" && "bg-card text-foreground shadow-sm",
                )}
              >
                <CalendarRange className="h-4 w-4" />
                <span className="hidden sm:inline">Personalizado</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">De</Label>
                  <Input type="date" value={draft.from} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Até</Label>
                  <Input type="date" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
                </div>
              </div>
              <Button
                className="w-full"
                disabled={!draft.from || !draft.to || draft.from > draft.to}
                onClick={() => { setRange(draft); setPreset("custom"); writeStored(PRESET_KEY, "30"); setCustomOpen(false); }}
              >
                Aplicar
              </Button>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </header>
  );

  if (isLoading || wsLoading) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
        </div>
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    );
  }

  if (!current) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <Panel className="items-center py-10 text-center">
          <h2 className="text-lg font-bold">Nenhum pipeline ainda</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            Crie um pipeline com suas etapas para acompanhar conversão, resultados e crescimento aqui.
          </p>
          <Button asChild className="mt-2"><Link to="/pipeline">Abrir pipeline</Link></Button>
        </Panel>
      </div>
    );
  }

  const goalsDialog = (
    <FunnelGoalsDialog
      open={goalsOpen}
      onOpenChange={setGoalsOpen}
      pipelineId={current.id}
      pipelineName={current.name}
      stages={data?.stages ?? []}
      goals={goals}
    />
  );

  const cohortPanel = (() => {
    const stages=data?.stages??[], raw=data?.allLeads??[];
    const sourceOf=(l:typeof raw[number])=>l.source?.trim()||"Sem origem";
    const qualOf=(l:typeof raw[number])=>l.lead_classification||"Sem classificação";
    const sources=[...new Set(raw.map(sourceOf))].sort();
    const qualifications=[...new Set(raw.map(qualOf))].sort();
    const matches=(l:typeof raw[number])=>(biSource==="all"||sourceOf(l)===biSource)&&(biQualification==="all"||qualOf(l)===biQualification);
    const leads=(data?.leads??[]).filter(matches), all=raw.filter(matches);
    const allowed=new Set(all.map(l=>l.id));
    const byStage=new Map(stages.map(s=>[s.id,stageRole(s,goals)]));
    const byLead=new Map(all.map(l=>[l.id,l]));
    const day=(v:string)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(v));
    const bucket=(v:string)=>{const d=day(v);if(grouping==="month")return d.slice(0,7);if(grouping==="week"){const t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()-((t.getUTCDay()+6)%7));return t.toISOString().slice(0,10);}return d;};
    const rows=new Map<string,Map<string,Set<string>>>();
    const add=(date:string,role:string,id:string)=>{if(!rows.has(date))rows.set(date,new Map());const row=rows.get(date)!;if(!row.has(role))row.set(role,new Set());row.get(role)!.add(id);};
    if(cohortMode==="acquisition")for(const l of leads){const d=bucket(l.created_at);add(d,"entrada",l.id);for(const sid of new Set([l.stage_id,...(data?.stageHistory?.[l.id]??[])])){const role=sid?byStage.get(sid):undefined;if(role&&role!=="ignorar"&&role!=="entrada")add(d,role,l.id);}}
    if(cohortMode==="movement"){for(const l of leads)add(bucket(l.created_at),"entrada",l.id);for(const e of data?.movementEvents??[]){if(!allowed.has(e.lead_id))continue;const d=day(e.created_at);if(!allTime&&(d<from||d>to))continue;const role=byStage.get(e.stage_id);if(role&&role!=="ignorar"&&role!=="entrada")add(bucket(e.created_at),role,e.lead_id);}}
    if(cohortMode==="position")for(const l of all){const role=l.stage_id?byStage.get(l.stage_id):"entrada";if(role&&role!=="ignorar")add("Agora",role,l.id);}
    const keys=[...STEPS,"noshow","perdido","nutricao"];
    const labels:Record<string,string>={...STEP_LABEL,...goals.labels,noshow:"No-show",perdido:"Perdidos",nutricao:"Nutrição"};
    const entries=[...rows].sort(([a],[b])=>a.localeCompare(b));
    const chosen=cohortMode!=="position"&&rows.has(selectedBucket)?selectedBucket:"all";
    const aggregate=new Map<string,Set<string>>();
    for(const [d,row] of entries){if(chosen!=="all"&&d!==chosen)continue;for(const [k,ids] of row){if(!aggregate.has(k))aggregate.set(k,new Set());for(const id of ids)aggregate.get(k)!.add(id);}}
    const idsFor=(k:string)=>[...(aggregate.get(k)??[])];
    const count=(k:string)=>idsFor(k).length;
    const pct=(n:number,d:number)=>d?fmtPct(n/d*100):"—";
    const acquisition=cohortMode==="acquisition";
    const mix=(a:string,b:string,t:number)=>"#"+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t).toString(16).padStart(2,"0")).join("");
    const contrast=(hex:string)=>{const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.179?"#000000":"#FFFFFF";};
    const ink=palette.ink, primary=palette.primary;
    const tones=STEPS.map((_,i)=>mix(ink,primary,i/5));
    const dateLabel=(d:string)=>d==="Agora"?d:d.length===7?d.slice(5)+"/"+d.slice(0,4):d.slice(8)+"/"+d.slice(5,7)+"/"+d.slice(0,4);
    const open=(k:string)=>setDetail({label:labels[k],ids:idsFor(k)});
    const goToLeads=(label:string,ids:string[])=>{
      if(!activeOrganizationId)return;
      try {const token=crypto.randomUUID();sessionStorage.setItem("core-dashboard:"+token,JSON.stringify({org:activeOrganizationId,label,ids}));void navigate({to:"/leads",search:{dashboard:token,q:"",pipeline:"todos",stage:"todos",sort:"recent"}});}
      catch {toast.error("Não foi possível abrir a seleção de leads.");}
    };
    const tip=(label:string,description:string,ids:string[]) => <TooltipContent side="top" className="w-72 max-w-[85vw] border bg-popover p-3 text-popover-foreground shadow-lg"><p className="font-bold">{label} · {ids.length} leads</p><p className="my-2 text-muted-foreground">{description}</p><div className="max-h-56 overflow-y-auto overscroll-contain">{ids.map(id=><div key={id} className="border-b py-1">{byLead.get(id)?.name??id}</div>)}{!ids.length&&<p>Nenhum lead.</p>}</div></TooltipContent>;
    const stageDescription=acquisition?"Leads captados no recorte que alcançaram esta etapa, conforme histórico disponível.":cohortMode==="movement"?"Leads com entrada ou passagem registrada nesta etapa no período.":"Leads que estão nesta etapa atualmente.";
    const graphMax=Math.max(1,...entries.map(([,row])=>Math.max(row.get("entrada")?.size??0,row.get("realizada")?.size??0)));
    const transitions=STEPS.slice(1).map((k,i)=>{const prev=aggregate.get(STEPS[i]);const both=idsFor(k).filter(id=>prev?.has(id)).length;return {k,prev:STEPS[i],both,base:prev?.size??0};});
    const bottleneck=transitions.filter(t=>t.base>0).sort((a,b)=>a.both/a.base-b.both/b.base)[0];
    const sourceStats=new Map<string,{total:number;meet:number}>();
    for(const l of leads){if(chosen!=="all"&&bucket(l.created_at)!==chosen)continue;const k=sourceOf(l);const x=sourceStats.get(k)??{total:0,meet:0};x.total++;if(aggregate.get("realizada")?.has(l.id))x.meet++;sourceStats.set(k,x);}
    const target=goals.targets.steps.realizada;
    const targetRate=target&&target>0?count("realizada")/target*100:null;
    const card="min-w-0 rounded-2xl border bg-card p-4 shadow-sm";
    const reset=()=>{setBiSource("all");setBiQualification("all");setSelectedBucket("all");setPipelineId("all");choosePreset(30);setDetail(null);};
    return <TooltipProvider delayDuration={180}><div className="grid min-w-0 gap-3 xl:grid-cols-[180px_minmax(0,1fr)]">
      <aside className="space-y-4 rounded-2xl p-4" style={{background:ink,color:contrast(ink)}}><div><p className="text-xs font-bold tracking-widest" style={{color:contrast(ink)}}>SALES BI</p><h2 className="mt-1 text-lg font-bold">Filtros</h2></div>
      <div className="space-y-1">{([["acquisition","Aquisição"],["movement","Movimentação"],["position","Posição atual"]] as const).map(([k,l])=><button key={k} className={cn("block w-full rounded-lg px-2 py-2 text-left text-xs font-semibold",cohortMode===k?"font-bold":"hover:opacity-80")} style={cohortMode===k?{background:primary,color:contrast(primary)}:undefined} onClick={()=>{setCohortMode(k);setSelectedBucket("all");setDetail(null);}}>{l}</button>)}</div>
      <label className="block text-xs">Pipeline<select className="mt-1 w-full rounded-md bg-white p-2 text-slate-900" value={pipelineId} onChange={e=>{setPipelineId(e.target.value);setDetail(null);setSelectedBucket("all");}}><option value="all">Todos</option>{pipelines.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block text-xs">Origem<select className="mt-1 w-full rounded-md bg-white p-2 text-slate-900" value={biSource} onChange={e=>{setBiSource(e.target.value);setDetail(null);setSelectedBucket("all");}}><option value="all">Todas</option>{sources.map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="block text-xs">Qualificação<select className="mt-1 w-full rounded-md bg-white p-2 text-slate-900" value={biQualification} onChange={e=>{setBiQualification(e.target.value);setDetail(null);setSelectedBucket("all");}}><option value="all">Todas</option>{qualifications.map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="block text-xs">Data de aquisição / movimento<select className="mt-1 w-full rounded-md bg-white p-2 text-slate-900" value={chosen} onChange={e=>{setSelectedBucket(e.target.value);setDetail(null);}}><option value="all">Período completo</option>{cohortMode!=="position"&&entries.map(([d])=><option key={d} value={d}>{dateLabel(d)}</option>)}</select></label>
      <Button className="w-full hover:opacity-90" style={{background:primary,color:contrast(primary)}} onClick={reset}>Limpar filtros</Button></aside>
      <div className="min-w-0 space-y-3"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[{n:cohortMode==="position"?"Na entrada":"Leads captados",v:count("entrada"),c:tones[0]},{n:"Conectados",v:count("conectado"),c:tones[1]},{n:"Reuniões realizadas",v:count("realizada"),c:tones[3]},{n:acquisition?"Conversão em venda":"Ganhos",v:acquisition?pct(count("ganho"),count("entrada")):count("ganho"),c:primary}].map((m,i)=><div key={m.n} className={card}><div className="flex items-center gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white" style={{background:m.c,color:contrast(m.c)}}>{["↗","◎","✓","◈"][i]}</span><div className="min-w-0"><p className="text-xs font-semibold text-muted-foreground">{m.n}</p><strong className="text-xl font-extrabold tabular-nums sm:text-2xl">{m.v}</strong></div></div></div>)}</div>
      <div className="grid gap-3 2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className={card}><h2 className="text-lg font-extrabold">{acquisition?"Funil de conversão por aquisição":"Volume por etapa"}</h2><p className="mb-4 text-xs text-muted-foreground">{acquisition?"Jornada dos mesmos leads captados no período":"Passagens registradas por etapa"}</p><div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3"><div className="space-y-1">{STEPS.map((k,i)=><Tooltip key={k}><TooltipTrigger asChild><button onClick={()=>open(k)} className="mx-auto flex h-14 flex-col items-center justify-center text-white transition hover:brightness-110 focus-visible:outline focus-visible:outline-2" style={{width:(100-i*12)+"%",clipPath:"polygon(0 0,100% 0,92% 100%,8% 100%)",background:tones[i],color:contrast(tones[i])}}><strong className="text-xl leading-tight">{count(k)}</strong>{acquisition&&<span className="text-xs">{pct(count(k),count("entrada"))}</span>}</button></TooltipTrigger>{tip(labels[k],stageDescription,idsFor(k))}</Tooltip>)}</div><div className="space-y-1">{STEPS.map((k,i)=><div key={k} className="flex items-center gap-1"><Tooltip><TooltipTrigger asChild><button onClick={()=>open(k)} className="flex h-14 w-full items-center justify-between gap-1 border-b text-left hover:bg-muted/50"><span className="text-xs font-semibold"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{background:tones[i]}}/>{labels[k]}</span><span className="text-right text-sm font-bold">{acquisition?pct(count(k),count("entrada")):count(k)}{acquisition&&i>0&&<small className="block text-[10px] font-normal text-muted-foreground">{pct(transitions[i-1].both,transitions[i-1].base)} da anterior</small>}</span></button></TooltipTrigger>{tip(labels[k],stageDescription,idsFor(k))}</Tooltip><Button size="icon" variant="ghost" title={"Filtrar leads: "+labels[k]} aria-label={"Filtrar leads: "+labels[k]} onClick={()=>goToLeads(labels[k],idsFor(k))}><Filter className="h-4 w-4"/></Button></div>)}</div></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] text-muted-foreground">Passe o mouse para detalhes ou use o filtro da etapa.</p><Button size="sm" variant="outline" onClick={()=>goToLeads("Funil comercial",[...new Set([...aggregate.values()].flatMap(x=>[...x]))])}><Filter className="mr-1 h-4 w-4"/> Ver leads do funil</Button></div></div>
      <div className="grid gap-3"><div className={card}><h3 className="font-extrabold">Conversão por origem</h3><p className="mb-3 text-xs text-muted-foreground">Reuniões realizadas por captação</p>{acquisition?[...sourceStats].sort((a,b)=>b[1].meet/b[1].total-a[1].meet/a[1].total).slice(0,8).map(([n,x])=><button key={n} onClick={()=>{setBiSource(biSource===n?"all":n);setDetail(null);}} className="mb-2 block w-full text-left"><div className="flex justify-between text-xs"><span>{n}</span><strong>{pct(x.meet,x.total)}</strong></div><div className="mt-1 h-2 rounded-full bg-muted"><div className="h-2 rounded-full" style={{background:primary,width:x.meet/x.total*100+"%"}}/></div></button>):<p className="text-xs text-muted-foreground">Disponível na visão de aquisição.</p>}</div>
      <div className={card}><h3 className="font-extrabold">Meta e desempenho</h3><div className="mt-3 flex flex-wrap items-center gap-4"><div className="relative w-32 shrink-0"><svg viewBox="0 0 140 85" className="w-full"><path d="M12 72 A58 58 0 0 1 128 72" stroke="#e2e8f0" strokeWidth="12" fill="none" strokeLinecap="round"/><path d="M12 72 A58 58 0 0 1 128 72" pathLength="100" stroke={primary} strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray={(acquisition&&targetRate!==null?Math.min(100,targetRate):0)+" 100"}/><text x="70" y="62" textAnchor="middle" fontSize="20" fontWeight="bold" fill="currentColor">{acquisition&&targetRate!==null?fmtPct(targetRate):"—"}</text></svg><p className="text-center text-[10px] text-muted-foreground">{acquisition&&target?count("realizada")+" de "+target:"Meta não configurada / aplicável"}</p></div><div className="flex-1 space-y-2">{keys.slice(6).map((k,i)=><button key={k} onClick={()=>open(k)} className="flex w-full justify-between gap-2 text-xs"><span><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{background:["#F59E0B","#EF6476","#7954CC"][i]}}/>{labels[k]}</span><strong>{count(k)}</strong></button>)}</div></div></div></div>
      {cohortMode!=="position"&&<div className={card}><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-extrabold">Evolução da aquisição</h3><p className="text-xs text-muted-foreground">Captados · Reuniões realizadas</p></div><div className="flex gap-1">{([["day","Dia"],["week","Semana"],["month","Mês"]] as const).map(([k,l])=><Button key={k} size="sm" variant={grouping===k?"secondary":"ghost"} onClick={()=>{setGrouping(k);setSelectedBucket("all");setDetail(null);}}>{l}</Button>)}</div></div><div className="mt-3 overflow-x-auto"><div className="flex min-w-full items-end gap-1" style={{width:entries.length*48+"px"}}>{entries.map(([d,row])=>{const n=row.get("entrada")?.size??0,m=row.get("realizada")?.size??0;return <button key={d} title={dateLabel(d)+" · "+n+" captados · "+m+" reuniões"} onClick={()=>{setSelectedBucket(chosen===d?"all":d);setDetail(null);}} className={cn("flex min-w-[44px] flex-1 flex-col items-center rounded-lg p-1",chosen===d?"ring-1":"hover:bg-muted")} style={chosen===d?{background:primary+"18",boxShadow:"inset 0 0 0 1px "+primary}:undefined}><span className="text-xs font-bold">{n}</span><div className="flex h-24 w-full items-end justify-center gap-1"><div className="w-[38%] rounded-t" style={{background:ink,height:n/graphMax*100+"%"}}/><div className="w-[38%] rounded-t" style={{background:primary,height:m/graphMax*100+"%"}}/></div><span className="mt-1 text-[10px]">{dateLabel(d).slice(0,5)}</span></button>;})}</div></div></div>}
      <div className="rounded-2xl border bg-card p-4" style={{borderColor:primary+"66",backgroundImage:"linear-gradient("+primary+"0d,"+primary+"0d)"}}><h3 className="font-extrabold"><span style={{color:primary}}>✦</span> Diagnóstico comercial</h3><p className="mt-2 text-sm font-semibold">{acquisition?count("entrada")-count("conectado")+" leads sem conexão registrada":"Visão de movimentação ou posição atual"}</p><p className="mt-2 text-xs">{acquisition&&bottleneck?"Menor passagem registrada: "+labels[bottleneck.prev]+" → "+labels[bottleneck.k]+" ("+pct(bottleneck.both,bottleneck.base)+").":"Selecione aquisição para analisar gargalos."}</p><p className="mt-2 text-[10px] opacity-70">Diagnóstico calculado, sem uso de IA.</p></div>
      </div>
      {detail&&<div className={card}><div className="flex justify-between"><strong>{detail.label} · {detail.ids.length} leads</strong><Button size="sm" variant="outline" onClick={()=>goToLeads(detail.label,detail.ids.filter(id=>allowed.has(id)))}>Abrir lista filtrada</Button><Button size="sm" variant="ghost" onClick={()=>setDetail(null)}>Fechar</Button></div><div className="max-h-64 overflow-y-auto">{detail.ids.filter(id=>allowed.has(id)).map(id=><div key={id} className="flex items-center justify-between gap-2 border-b py-2 text-sm"><span>{byLead.get(id)?.name??id}</span><LeadJourneyButton leadId={id}/></div>)}</div></div>}
      <p className="text-xs text-muted-foreground">Histórico disponível, sem presumir etapas anteriores. Pipeline conforme localização atual. Metas configuradas não são rateadas por filtros.</p></div></div></TooltipProvider>;
  })();

  if (view === "funil") {
    return (
      <div className="flex flex-col gap-4 sm:gap-5">
        {header}
        {history.isError ? <div className="rounded-xl border p-4 text-sm">Não foi possível carregar o histórico comercial. <Button variant="outline" onClick={()=>history.refetch()}>Tentar novamente</Button></div> : !history.data ? <div className="rounded-xl border p-5"><p className="mb-3 text-sm text-muted-foreground">Carregando histórico e indicadores do funil…</p><Skeleton className="h-48 w-full"/></div> : cohortPanel}
        {history.data && <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Relatório de objetivos (visão anterior)</summary><FunnelDashboard
          f={goalFunnel.cur}
          prev={goalFunnel.prev}
          onOpenGoals={() => (isAll ? toast.info("Os objetivos são de cada pipeline: escolha um pipeline no seletor para editar.") : setGoalsOpen(true))}
        /></details>}
        {goalsDialog}
      </div>
    );
  }

  const x = metrics;
  const growth = x.prev4 > 0 ? Math.round(((x.last4 - x.prev4) / x.prev4) * 100) : null;
  const funnel = [
    { label: "Leads", value: x.m.leads },
    { label: "Conectados", value: x.m.conectados },
    { label: "Reunião agendada", value: x.m.agendadas },
    { label: "Reunião realizada", value: x.m.realizadas },
    { label: "Proposta enviada", value: x.m.cof },
    { label: "Ganhos", value: x.m.ganhos },
  ];
  const kanbanStages = x.stages.map((s) => ({
    ...s,
    kind: classifyStage(s),
    agg: x.byStage.get(s.id) ?? { count: 0, total: 0, periodo: 0 },
  }));
  // Visão geral com mais de um pipeline: uma faixa por pipeline (etapas diferentes não se misturam).
  const kanbanGroups: { id: string; name: string | null; stages: typeof kanbanStages }[] = [];
  for (const st of kanbanStages) {
    const pid = (isAll && pipelines.length > 1 ? (st as { pipeline_id?: string }).pipeline_id : undefined) ?? "one";
    let g = kanbanGroups.find((x) => x.id === pid);
    if (!g) { g = { id: pid, name: pid === "one" ? null : pipeName.get(pid) ?? "Pipeline", stages: [] }; kanbanGroups.push(g); }
    g.stages.push(st);
  }
  const classRows = [
    { key: "hot" as const, label: "Quente", box: "bg-score-hot/10", text: "text-score-hot", bar: "bg-score-hot" },
    { key: "warm" as const, label: "Morno", box: "bg-score-warm/10", text: "text-score-warm", bar: "bg-score-warm" },
    { key: "cold" as const, label: "Frio", box: "bg-score-cold/10", text: "text-score-cold", bar: "bg-score-cold" },
    { key: "nutrition" as const, label: "Nutrição", box: "bg-score-nutrition/10", text: "text-score-nutrition", bar: "bg-score-nutrition" },
  ].filter((r) => r.key !== "nutrition" || x.classes.nutrition.n > 0);
  const hotRate = pct1(x.classes.hot.won, x.classes.hot.n);
  const coldRate = pct1(x.classes.cold.won, x.classes.cold.n);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {header}
      {goalsDialog}

      {/* Indicadores principais */}
      <section aria-label="Indicadores principais" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Kpi
          label={allTime ? "Leads no pipeline" : "Leads novos"}
          value={String(x.m.leads)}
          delta={allTime ? null : changeBadge(x.m.leads, x.prev.leads)}
          hint={allTime ? "todos os leads, em qualquer etapa" : `vs. ${x.prev.leads} no período anterior`}
          spark={x.weeks.map((w) => w.leads)}
        />
        <Kpi
          label="Taxa de conversão"
          value={fmtPct(x.conv)}
          delta={allTime ? null : ppBadge(x.conv, x.prevConv, x.m.leads + x.prev.leads > 0)}
          hint={allTime ? "ganhos ÷ todos os leads" : "ganhos ÷ leads do período"}
          spark={x.weeks.map((w) => (w.leads ? w.ganhos / w.leads : 0))}
        />
        <Kpi
          label="Negócios ganhos"
          value={String(x.closed.count)}
          extra={x.closed.value > 0 ? money(x.closed.value) : undefined}
          delta={allTime ? null : changeBadge(x.closed.count, x.prevClosed.count)}
          hint={allTime ? "em etapas de ganho" : `vs. ${x.prevClosed.count} no período anterior`}
          spark={x.weeks.map((w) => w.ganhos)}
        />
        <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-transparent bg-[var(--brand-dark)] p-4 text-white dark:border-primary/25 dark:bg-[var(--brand-deep)] sm:gap-2.5 sm:p-5">
          <p className="text-xs font-semibold text-white/70 sm:text-[13px]">Em negociação</p>
          <p className="truncate text-[22px] font-extrabold tracking-tight tabular-nums sm:text-[32px]">{money(x.openValue)}</p>
          <p className="text-xs sm:text-[13px]">
            <span className="rounded-full bg-primary/15 px-2 py-0.5 font-bold text-[var(--brand-green)]">{x.open.length} leads</span>
            <span className="ml-1.5 hidden text-white/70 sm:inline">em etapas abertas</span>
          </p>
        </div>
      </section>

      {/* Evolução + funil */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Panel>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold sm:text-[17px]">Evolução</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {growth === null ? (
                  <>Leads novos e ganhos por semana · últimas 12 semanas</>
                ) : (
                  <>
                    Últimas 4 semanas: <strong className="text-foreground">{x.last4} leads</strong>,{" "}
                    <strong className={growth >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600"}>
                      {growth >= 0 ? "+" : ""}{growth}%
                    </strong>{" "}
                    vs. as 4 anteriores
                  </>
                )}
              </p>
            </div>
            <div className="flex gap-4 text-xs font-semibold text-muted-foreground">
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px] bg-primary/40" />Leads novos</span>
              <span className="flex items-center gap-1.5"><span className="h-[3px] w-3.5 rounded bg-foreground" />Ganhos</span>
            </div>
          </div>
          <div className="mt-3 h-[200px] sm:h-[250px]">
            <Suspense fallback={<div className="h-full animate-pulse rounded-xl bg-muted/50" />}>
              <WeeklyChart weeks={x.weeks} />
            </Suspense>
          </div>
        </Panel>

        <Panel>
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold sm:text-[17px]">Funil de conversão</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">Leads do período em cada etapa</p>
            </div>
          </div>
          <div className="mt-2 flex flex-col gap-2.5">
            {funnel.map((f, i) => {
              return (
                <div key={f.label}>
                  <div className="flex items-baseline justify-between gap-3 text-[13px] font-semibold">
                    <span className="truncate">{f.label}</span>
                    <span className="flex items-baseline gap-2 tabular-nums">
                      {i > 0 && (
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {x.m.leads > 0 ? `${Math.round((f.value / x.m.leads) * 100)}%` : "—"}
                        </span>
                      )}
                      {f.value}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-muted">
                    <div
                      className="h-2 rounded-full bg-primary"
                      style={{
                        width: `${x.m.leads ? Math.max(f.value ? 2 : 0, (f.value / x.m.leads) * 100) : 0}%`,
                        opacity: 0.45 + (i / (funnel.length - 1)) * 0.55,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-auto flex justify-between border-t pt-3 text-[13px]">
            <span className="text-muted-foreground">Conversão total · % sobre os leads do período</span>
            <strong>{fmtPct(x.conv)}</strong>
          </div>
        </Panel>
      </section>

      {/* Kanban agora */}
      <Panel className="gap-4 pr-0 sm:pr-0">
        <div className="flex flex-wrap items-end justify-between gap-3 pr-4 sm:pr-5">
          <div>
            <h2 className="text-base font-extrabold sm:text-[17px]">Kanban agora</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {x.total} leads {isAll && pipelines.length > 1 ? `em ${pipelines.length} pipelines` : "no pipeline"} · {x.open.length} em aberto · {money(x.openValue)} em negociação
            </p>
          </div>
          <Link to="/pipeline" className="flex items-center gap-1 text-[13px] font-bold text-emerald-700 hover:underline dark:text-emerald-400">
            Abrir pipeline <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {kanbanStages.length === 0 ? (
          <p className="pr-4 text-sm text-muted-foreground">Nenhuma etapa configurada.</p>
        ) : (
          kanbanGroups.map((g) => {
            const list = g.stages;
            const groupTotal = list.reduce((acc, s) => acc + s.agg.count, 0);
            return (
              <div key={g.id} className="flex flex-col gap-2.5">
                {g.name && (
                  <p className="pr-4 text-[13px] font-bold sm:pr-5">
                    {g.name}
                    <span className="ml-2 font-medium text-muted-foreground">
                      {groupTotal} leads · {money(list.filter((s) => !["ganho", "perdido", "nutricao"].includes(s.kind)).reduce((a, s) => a + s.agg.total, 0))} em negociação
                    </span>
                  </p>
                )}
                {groupTotal > 0 && (
                  <div aria-hidden className="mr-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full sm:mr-5 sm:h-3">
                    {list.filter((s) => s.agg.count > 0).map((s) => (
                      <div key={s.id} style={{ flex: s.agg.count, backgroundColor: s.color }} />
                    ))}
                  </div>
                )}
                <div className="flex snap-x gap-2.5 overflow-x-auto pb-1 pr-4 [scrollbar-width:none] sm:pr-5 lg:grid lg:grid-cols-[repeat(auto-fit,minmax(140px,1fr))] lg:overflow-visible">
                  {list.map((s) => {
                    const final = s.kind === "ganho" || s.kind === "perdido" || s.kind === "nutricao";
                    return (
                      <div
                        key={s.id}
                        className={cn(
                          "w-[132px] shrink-0 snap-start rounded-xl border border-t-4 p-3 lg:w-auto",
                          s.kind === "ganho" && "bg-primary/5",
                          (s.kind === "perdido" || s.kind === "nutricao") && "bg-muted/50",
                        )}
                        style={{ borderTopColor: s.color }}
                      >
                        <p className="truncate text-xs font-bold text-muted-foreground" title={s.name}>{s.name}</p>
                        <p className={cn(
                          "mt-1 text-2xl font-extrabold tabular-nums sm:text-[26px]",
                          s.kind === "ganho" && "text-emerald-700 dark:text-emerald-400",
                          s.kind === "perdido" && "text-muted-foreground",
                        )}>
                          {s.agg.count}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {s.kind === "perdido" && groupTotal
                            ? `${Math.round((s.agg.count / groupTotal) * 100)}% dos leads`
                            : money(s.agg.total)}
                        </p>
                        <p className={cn(
                          "mt-1.5 text-xs font-bold",
                          final ? "font-semibold text-muted-foreground" : "text-emerald-700 dark:text-emerald-400",
                        )}>
                          {final ? "etapa final" : allTime ? (groupTotal ? `${Math.round((s.agg.count / groupTotal) * 100)}% do pipeline` : "—") : s.agg.periodo ? `+${s.agg.periodo} no período` : "— no período"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </Panel>

      {/* Tags, classificação e origem */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Panel>
          <div>
            <h2 className="text-base font-extrabold sm:text-[17px]">Por tag</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">% dos {x.m.leads} leads do período</p>
          </div>
          {!x.hasTags ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma tag configurada. Configure em Pipeline → Configurações → Tags de conversão.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {x.tagRows.map((t) => {
                const p = x.m.leads ? Math.round((t.count / x.m.leads) * 100) : 0;
                return (
                  <div key={t.slug} className="text-[13px]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 font-semibold">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                        <span className="truncate">{t.name}</span>
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        {t.count} <span className="font-medium text-muted-foreground">· {p}%</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                      <div className="h-1.5 rounded-full" style={{ width: `${p}%`, backgroundColor: t.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel>
          <div>
            <h2 className="text-base font-extrabold sm:text-[17px]">Classificação dos leads</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Lead scoring dos formulários · {x.classified} classificados</p>
          </div>
          {x.classified === 0 ? (
            <p className="text-sm text-muted-foreground">
              Aparece quando os leads chegam por formulários com lead scoring.{" "}
              <Link to="/formularios" className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400">Ver formulários</Link>
            </p>
          ) : (
            <>
              <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                {classRows.filter((r) => x.classes[r.key].n > 0).map((r) => (
                  <div key={r.key} className={r.bar} style={{ flex: x.classes[r.key].n }} />
                ))}
              </div>
              <div className={cn("grid gap-2", classRows.length === 4 ? "grid-cols-2 sm:grid-cols-4 md:grid-cols-2" : "grid-cols-3")}>
                {classRows.map((r) => {
                  const c = x.classes[r.key];
                  return (
                    <div key={r.key} className={cn("min-w-0 rounded-xl p-3", r.box)}>
                      <p className={cn("text-xs font-bold", r.text)}>{r.label}</p>
                      <p className="mt-0.5 text-2xl font-extrabold tabular-nums">{c.n}</p>
                      <p className="text-[11px] leading-snug text-muted-foreground sm:text-xs">
                        {c.won} ganhos · {c.n ? Math.round((c.won / c.n) * 100) : 0}%
                      </p>
                    </div>
                  );
                })}
              </div>
              {hotRate > 0 && (
                <p className="text-[13px] text-muted-foreground">
                  {coldRate > 0 ? (
                    <>Leads <strong className="text-foreground">quentes</strong> convertem{" "}
                      <strong className="text-foreground">{Math.round(hotRate / coldRate)}×</strong> mais que os frios.</>
                  ) : (
                    <><strong className="text-foreground">{Math.round(hotRate)}%</strong> dos leads quentes viraram negócio.</>
                  )}
                </p>
              )}
            </>
          )}
        </Panel>

        <Panel className="md:col-span-2 xl:col-span-1">
          <div>
            <h2 className="text-base font-extrabold sm:text-[17px]">Origem dos leads</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Leads novos e conversão por canal</p>
          </div>
          {x.sourceRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem leads no período.</p>
          ) : (
            <div className="flex flex-col text-[13px]">
              <div className="grid grid-cols-[minmax(0,1fr)_56px_64px] gap-2 border-b pb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                <span>Canal</span><span className="text-right">Leads</span><span className="text-right">Conv.</span>
              </div>
              {x.sourceRows.map((s, i) => (
                <div
                  key={s.name}
                  className={cn("grid grid-cols-[minmax(0,1fr)_56px_64px] gap-2 py-2", i < x.sourceRows.length - 1 && "border-b border-border/60")}
                >
                  <span className="truncate font-semibold">{s.name}</span>
                  <span className="text-right tabular-nums">{s.n}</span>
                  <span className={cn("text-right tabular-nums", s.name === x.bestSource && "font-bold text-emerald-700 dark:text-emerald-400")}>
                    {fmtPct(s.conv)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </section>
    </div>
  );
}

function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3.5 rounded-2xl border bg-card p-4 text-card-foreground sm:p-5", className)}>
      {children}
    </div>
  );
}

type DeltaBadge = { text: string; tone: "up" | "down" | "flat" } | null;

function changeBadge(cur: number, prev: number): DeltaBadge {
  if (!cur && !prev) return null;
  if (!prev) return { text: "novo", tone: "up" };
  const d = Math.round(((cur - prev) / prev) * 100);
  if (d === 0) return { text: "0%", tone: "flat" };
  return { text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}%`, tone: d > 0 ? "up" : "down" };
}

function ppBadge(cur: number, prev: number, show: boolean): DeltaBadge {
  if (!show) return null;
  const d = Math.round((cur - prev) * 10) / 10;
  if (d === 0) return { text: "0 p.p.", tone: "flat" };
  return {
    text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d).toLocaleString("pt-BR")} p.p.`,
    tone: d > 0 ? "up" : "down",
  };
}

function Kpi({
  label, value, extra, delta, hint, spark,
}: { label: string; value: string; extra?: string; delta: DeltaBadge; hint: string; spark: number[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border bg-card p-4 text-card-foreground sm:gap-2.5 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground sm:text-[13px]">{label}</p>
        <Sparkline values={spark} className="hidden sm:block" />
      </div>
      <p className="truncate text-[26px] font-extrabold tracking-tight tabular-nums sm:text-[32px]">
        {value}
        {extra && <span className="ml-1.5 text-sm font-bold text-muted-foreground sm:text-lg">· {extra}</span>}
      </p>
      <div className="flex min-w-0 items-center gap-2 text-xs sm:text-[13px]">
        {delta && (
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 font-bold",
              delta.tone === "up" && "bg-primary/15 text-emerald-700 dark:text-emerald-300",
              delta.tone === "down" && "bg-rose-500/10 text-rose-600 dark:text-rose-400",
              delta.tone === "flat" && "bg-muted text-muted-foreground",
            )}
          >
            {delta.text}
          </span>
        )}
        <span className="hidden truncate text-muted-foreground sm:inline">{hint}</span>
      </div>
    </div>
  );
}

function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const w = 96;
  const h = 30;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  if (max === min) return null;
  const pts = values
    .map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / (max - min)) * (h - 4)).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className={cn("shrink-0", className)}>
      <polyline points={pts} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Logo da empresa em JPEG (fundo branco) para o PDF; sem logo ou sem acesso, segue sem ela. */
async function logoJpeg(url: string): Promise<{ bytes: Uint8Array; w: number; h: number } | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((ok, fail) => {
      const t = setTimeout(() => fail(new Error("tempo")), 6000);
      img.onload = () => { clearTimeout(t); ok(); };
      img.onerror = () => { clearTimeout(t); fail(new Error("logo")); };
      img.src = url;
    });
    const scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
    if (!blob) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h };
  } catch {
    return null;
  }
}

/** Parte detalhada do PDF: busca o histórico só no clique e monta análise, tempos e listas. */
async function buildReportSection(o: {
  fetchReport: (a: { data: { organizationId?: string; stageIds: string[]; includeNoStage?: boolean } }) => Promise<any>;
  organizationId?: string;
  stages: { id: string; name: string; color?: string | null; is_won?: boolean | null; is_lost?: boolean | null; pipeline_id?: string | null }[];
  isAll: boolean;
  pipeName: Map<string, string>;
  tags: { slug: string; funnel_key?: string | null }[];
  from: string | null;
  to: string | null;
  money: (v: number) => string;
  palettePrimary: string;
  metrics: { leads: number; prevLeads: number | null; conv: number; prevConv: number | null; bestSource?: string | null; allTime: boolean };
  goal: { steps: { label: string; count: number; pctOfTotal: number; passFromPrev: number | null; target: number | null; belowTarget: boolean; key: string }[]; exits: Record<string, number>; objective: { label: string }; worst: { from: string; to: string; pass: number } | null; total: number };
  goalTitle: string;
}) {
  const { analyzeReport, buildInsights, fmtDuration } = await import("@/lib/dashboard/report-analysis");
  const { safeHex } = await import("@/lib/dashboard/dashboard-pdf");
  const raw = await o.fetchReport({ data: { organizationId: o.organizationId, stageIds: o.stages.map((s) => s.id), includeNoStage: o.isAll } });
  const kind = (s: (typeof o.stages)[number]) => {
    const k = classifyStage(s as never);
    return k === "ganho" || k === "perdido" || k === "nutricao" ? k : ("aberta" as const);
  };
  const stages = o.stages.map((s) => ({
    id: s.id, name: s.name, color: safeHex(s.color, "#94A3B8"), kind: kind(s),
    pipeline: o.isAll && o.pipeName.size > 1 && s.pipeline_id ? o.pipeName.get(s.pipeline_id) ?? null : null,
  }));
  const wonTagSlugs = new Set(o.tags.filter((t) => t.funnel_key === "ganho").map((t) => t.slug.toLowerCase()));
  const a = analyzeReport({
    stages, leads: raw.leads ?? [], events: raw.events ?? [], people: raw.people ?? {}, wonTagSlugs,
    from: o.from ? new Date(`${o.from}T00:00:00-03:00`) : null,
    to: o.to ? new Date(new Date(`${o.to}T00:00:00-03:00`).getTime() + 86400000) : null,
  });
  const DAY = 86400000;
  const pct = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")}%`;
  const LIMIT = 40;
  const goal = o.goal.total > 0 ? {
    title: o.goalTitle,
    objective: o.goal.objective.label,
    steps: o.goal.steps.map((st) => ({ label: st.label, count: st.count, pct: Math.round(st.pctOfTotal), pass: st.passFromPrev == null ? null : Math.round(st.passFromPrev), target: st.target, below: st.belowTarget })),
    exits: [["perdido", "Perdidos"], ["noshow", "No-show"], ["nutricao", "Nutrição"]].map(([k, label]) => ({ label: label!, count: o.goal.exits[k!] ?? 0 })),
    worst: o.goal.worst
      ? `${o.goal.steps.find((s) => s.key === o.goal.worst!.from)?.label ?? o.goal.worst.from} > ${o.goal.steps.find((s) => s.key === o.goal.worst!.to)?.label ?? o.goal.worst.to} (${Math.round(o.goal.worst.pass)}% passam)`
      : undefined,
  } : null;
  const TEMP_COLOR: Record<string, string> = { quente: "#E0452E", morno: "#D98A12", frio: "#4A6A86", nutricao: "#7C4DCC" };
  return {
    insights: buildInsights(a, o.metrics),
    goal,
    stageTimes: a.stageRows.map((s) => ({
      name: s.name, pipeline: s.pipeline, color: s.color ?? "#94A3B8", kind: s.kind, now: s.now,
      stuckAvg: s.kind === "aberta" ? fmtDuration(s.stuckAvg) : "—", stuckMax: s.kind === "aberta" ? fmtDuration(s.stuckMax) : "—",
      stuck7: s.stuck7, stayAvg: fmtDuration(s.stayAvg), stayMedian: fmtDuration(s.stayMedian), passages: s.passages,
      stuckDays: (s.stuckAvg ?? 0) / DAY,
    })),
    response: {
      avg: fmtDuration(a.response.avg), median: fmtDuration(a.response.median),
      within1h: a.response.within1h == null ? "—" : pct(a.response.within1h),
      considered: a.response.considered, answered: a.response.answered, waiting: a.response.waiting,
      oldest: fmtDuration(a.response.oldestWaiting), dist: a.response.dist,
    },
    people: a.people.map((p) => ({ name: p.name, leads: p.leads, won: p.won, conv: pct(p.conv), wonValue: o.money(p.wonValue), resp: fmtDuration(p.respAvg), hotOpen: p.hotOpen, stuck: p.stuck })),
    temps: a.temps.map((t) => ({ label: t.label, color: TEMP_COLOR[t.key] ?? o.palettePrimary, n: t.n, won: t.won, conv: t.n ? pct(t.won / t.n) : "—", wonValue: o.money(t.wonValue) })),
    won: {
      total: a.wonRows.length,
      value: o.money(a.wonRows.reduce((s, w) => s + w.value, 0)),
      avgDays: fmtDuration(a.wonAvgDays == null ? null : a.wonAvgDays * DAY),
      rows: a.wonRows.slice(0, LIMIT).map((w) => [w.company ? `${w.name} · ${w.company}` : w.name, o.money(w.value), w.source, w.temp, w.created, w.wonAt, w.daysToWin == null ? "—" : String(Math.round(w.daysToWin)), w.person, w.journey]),
    },
    hot: {
      total: a.hotOpen.length,
      idle: a.hotOpen.slice(0, LIMIT).map((h) => h.lastActivity == null || h.lastActivity > 3 * DAY),
      rows: a.hotOpen.slice(0, LIMIT).map((h) => [h.company ? `${h.name} · ${h.company}` : h.name, h.stage, fmtDuration(h.inStage), h.lastActivity == null ? "sem registro" : `há ${fmtDuration(h.lastActivity)}`, o.money(h.value), h.source, h.person]),
    },
    stuck: {
      total: a.stuck.length,
      rows: a.stuck.slice(0, LIMIT).map((h) => [h.company ? `${h.name} · ${h.company}` : h.name, h.stage, fmtDuration(h.inStage), h.lastActivity == null ? "sem registro" : `há ${fmtDuration(h.lastActivity)}`, h.temp, o.money(h.value), h.person]),
    },
    lost: {
      total: a.lost.length,
      byStage: a.lostByStage.slice(0, 3).map((x) => `${x.name}: ${x.n}`).join(" · "),
      rows: a.lost.slice(0, LIMIT).map((l) => [l.name, l.from, l.at, String(Math.round(l.days)), l.temp, l.source, l.person]),
    },
  };
}
