import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERIOD_LABEL } from "@/components/pipeline/PipelineFilters";
import type { Lead, PipelineStage } from "@/components/pipeline/types";
import {
  activeFilterCount, applyBoardFilters, EMPTY_BOARD_FILTERS, leadTemperature, periodRange,
  type BoardFilters, type PeriodPreset,
} from "@/lib/pipeline/board-filters";
import { exportPipelineLeads, monthlySummary, type ExportCtx } from "@/lib/pipeline/export-pipeline";
import type { TaskStat } from "@/lib/pipeline/report-filters";
import { cn } from "@/lib/utils";

const fmtDay = (d: string) => (d ? d.split("-").reverse().join("/") : "");

export function ExportLeadsDialog({
  open, onOpenChange, leads, stages, pipelineName, wonTagSlugs, boardFilters, search, taskStats,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  leads: Lead[];
  stages: PipelineStage[];
  pipelineName: string;
  wonTagSlugs: string[];
  boardFilters: BoardFilters;
  search: string;
  taskStats: Map<string, TaskStat>;
}) {
  const [period, setPeriod] = useState<PeriodPreset>("todos");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [useBoard, setUseBoard] = useState(true);
  const [byMonth, setByMonth] = useState(true);
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const [busy, setBusy] = useState(false);

  // Ao abrir, começa com o período que está no quadro.
  useEffect(() => {
    if (!open) return;
    setPeriod(boardFilters.period);
    setFrom(boardFilters.from);
    setTo(boardFilters.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const otherFilters = activeFilterCount({ ...boardFilters, period: "todos" }) + (search.trim() ? 1 : 0);

  const ctx: ExportCtx = useMemo(() => ({
    stageById: new Map(stages.map((s) => [s.id, s])),
    pipelineName,
    wonTagSlugs: new Set(wonTagSlugs.map((s) => s.toLowerCase())),
  }), [stages, pipelineName, wonTagSlugs]);

  const selected = useMemo(() => {
    const stageIds = new Set(stages.map((s) => s.id));
    const base: BoardFilters = useBoard
      ? { ...boardFilters, stageIds: boardFilters.stageIds.filter((id) => stageIds.has(id)) }
      : EMPTY_BOARD_FILTERS;
    const term = useBoard ? search.trim().toLowerCase() : "";
    const searched = !term ? leads : leads.filter((l) =>
      [l.name, l.company, l.email, l.phone, l.utm_campaign, l.utm_source, l.source]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
    return applyBoardFilters(searched, { ...base, period, from, to }, {
      stats: taskStats,
      temperatureOf: (l) => leadTemperature(l),
    });
  }, [leads, stages, useBoard, boardFilters, search, period, from, to, taskStats]);

  const months = useMemo(() => (byMonth ? monthlySummary(selected, ctx).slice(0, -1) : []), [byMonth, selected, ctx]);

  const range = periodRange({ period, from, to });
  const periodText = !range
    ? "todo o período"
    : period === "custom"
      ? `${fmtDay(from) || "início"} a ${fmtDay(to) || "hoje"}`
      : PERIOD_LABEL[period].toLowerCase();

  const run = async () => {
    if (!selected.length) return;
    setBusy(true);
    try {
      const slug = pipelineName.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
      const when = range ? `${range.from}_a_${range.to}`.replace("0000-01-01", "inicio").replace("9999-12-31", "hoje") : new Date().toISOString().slice(0, 10);
      await exportPipelineLeads({ leads: selected, ctx, format, byMonth, filename: `leads-${slug}-${when}` });
      toast.success(`${selected.length} leads exportados`);
      onOpenChange(false);
    } catch (e) {
      toast.error(`Não foi possível exportar: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Exportar leads</DialogTitle>
          <DialogDescription>Pipeline “{pipelineName}”. Escolha o período de entrada e os filtros.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Período de entrada do lead</Label>
            <Select value={period} onValueChange={(v) => setPeriod(v as PeriodPreset)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(PERIOD_LABEL) as PeriodPreset[]).map((p) => (
                  <SelectItem key={p} value={p}>{p === "todos" ? "Todo o período" : PERIOD_LABEL[p]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {period === "custom" && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="space-y-1">
                  <Label htmlFor="exp-from" className="text-xs text-muted-foreground">De</Label>
                  <Input id="exp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exp-to" className="text-xs text-muted-foreground">Até</Label>
                  <Input id="exp-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
                </div>
              </div>
            )}
          </div>

          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox checked={useBoard} onCheckedChange={(v) => setUseBoard(v === true)} className="mt-0.5" />
            <span>
              Aplicar os filtros do quadro
              <span className="block text-xs text-muted-foreground">
                {otherFilters
                  ? `${otherFilters} filtro${otherFilters > 1 ? "s" : ""} ativo${otherFilters > 1 ? "s" : ""} (origem, etapa, temperatura, tags, tarefas ou busca).`
                  : "Nenhum filtro ativo no quadro — use o botão Filtros do Pipeline para escolher origem, etapa, temperatura e tags."}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox checked={byMonth} onCheckedChange={(v) => setByMonth(v === true)} className="mt-0.5" />
            <span>
              Separar por mês
              <span className="block text-xs text-muted-foreground">
                Inclui a aba “Resumo por mês” (leads, ganhos, conversão, perdidos, temperatura e canal) e a coluna Mês.
              </span>
            </span>
          </label>

          <div className="space-y-1.5">
            <Label>Formato</Label>
            <div className="grid grid-cols-2 gap-2">
              {([
                ["xlsx", "Excel (.xlsx)", FileSpreadsheet],
                ["csv", "CSV", FileText],
              ] as const).map(([v, label, Icon]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={format === v}
                  onClick={() => setFormat(v)}
                  className={cn(
                    "flex h-10 items-center justify-center gap-2 rounded-md border text-sm font-medium",
                    format === v ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
            {format === "csv" && byMonth && (
              <p className="text-xs text-muted-foreground">O CSV tem uma aba só: vai a lista com a coluna Mês (o resumo por mês sai no Excel).</p>
            )}
          </div>

          <div className="rounded-md border bg-muted/40 p-3 text-sm">
            <p className="font-semibold">
              {selected.length} lead{selected.length === 1 ? "" : "s"} · {periodText}
            </p>
            {byMonth && months.length > 0 && (
              <ul className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                {months.map((m) => (
                  <li key={m.key} className="flex justify-between gap-2">
                    <span>{m.label}</span>
                    <span className="font-medium text-foreground">{m.leads} · {m.ganhos} ganho{m.ganhos === 1 ? "" : "s"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={run} disabled={busy || !selected.length}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            Exportar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
