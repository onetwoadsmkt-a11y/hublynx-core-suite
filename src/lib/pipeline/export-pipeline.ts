import type * as XLSXT from "xlsx";
import type { Lead, PipelineStage } from "@/components/pipeline/types";
import { leadTemperature } from "./board-filters";
import { isWonLead } from "./lead-status";

/**
 * Exportar leads do Pipeline (botão "Exportar" no cabeçalho do quadro).
 * Exporta os leads que passam no período + filtros escolhidos, em Excel ou CSV,
 * com a opção de separar por mês (aba "Resumo por mês" + coluna "Mês").
 */

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const TEMP_LABEL: Record<string, string> = { quente: "Quente", morno: "Morno", frio: "Frio", nutricao: "Nutrição" };

export type ExportCtx = {
  stageById: Map<string, PipelineStage>;
  pipelineName: string;
  wonTagSlugs: Set<string>;
};

/** "2026-08" a partir da data de entrada (horário local, o mesmo do filtro de período). */
export function monthKey(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** "Agosto/2026" */
export function monthLabel(key: string): string {
  if (!key) return "Sem data";
  const [y, m] = key.split("-");
  return `${MESES[Number(m) - 1] ?? m}/${y}`;
}

export type Channel = "Meta" | "Google" | "Outra UTM" | "Sem rastreio";

/** Canal de aquisição: Meta (fbclid ou utm de Facebook/Instagram), Google (gclid ou utm google), outra UTM ou sem rastreio. */
export function leadChannel(l: Pick<Lead, "fbclid" | "gclid" | "utm_source">): Channel {
  const src = (l.utm_source ?? "").trim().toLowerCase();
  if (l.fbclid || /^(fb|ig|meta)$|facebook|instagram/.test(src)) return "Meta";
  if (l.gclid || src.includes("google")) return "Google";
  if (src) return "Outra UTM";
  return "Sem rastreio";
}

function fmtDate(v?: string | null) {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("pt-BR");
}

type LeadX = Lead & { lead_classification?: string | null; converted_client_id?: string | null };

export function leadSituation(l: LeadX, ctx: ExportCtx): "Ganho" | "Perdido" | "Em aberto" {
  const stage = l.stage_id ? ctx.stageById.get(l.stage_id) : undefined;
  const wonStages = new Set(stage?.is_won ? [stage.id] : []);
  if (isWonLead(l, wonStages, ctx.wonTagSlugs)) return "Ganho";
  if (stage?.is_lost) return "Perdido";
  return "Em aberto";
}

export function exportRow(l: LeadX, ctx: ExportCtx, byMonth: boolean): Record<string, string | number> {
  const stage = l.stage_id ? ctx.stageById.get(l.stage_id) : undefined;
  const temp = leadTemperature(l);
  return {
    ...(byMonth ? { Mês: monthLabel(monthKey(l.created_at)) } : {}),
    "Data de entrada": fmtDate(l.created_at),
    Nome: l.name,
    Empresa: l.company ?? "",
    "E-mail": l.email ?? "",
    Telefone: l.phone ?? "",
    Cidade: l.city ?? "",
    Estado: l.state ?? "",
    Pipeline: ctx.pipelineName,
    Etapa: stage?.name ?? "",
    Situação: leadSituation(l, ctx),
    Temperatura: temp ? TEMP_LABEL[temp] : "",
    Valor: l.value != null ? Number(l.value) : "",
    Canal: leadChannel(l),
    Origem: l.source ?? "",
    "UTM Source": l.utm_source ?? "",
    "UTM Medium": l.utm_medium ?? "",
    "UTM Campaign": l.utm_campaign ?? "",
    "UTM Content": l.utm_content ?? "",
    "UTM Term": l.utm_term ?? "",
    Tags: (l.tags ?? []).join(", "),
    "Último contato": fmtDate(l.last_contact_at),
  };
}

export type MonthSummary = {
  key: string;
  label: string;
  leads: number;
  ganhos: number;
  perdidos: number;
  emAberto: number;
  valorGanho: number;
  quentes: number;
  mornos: number;
  frios: number;
  meta: number;
  google: number;
  outraUtm: number;
  semRastreio: number;
};

function emptySummary(key: string, label: string): MonthSummary {
  return {
    key, label, leads: 0, ganhos: 0, perdidos: 0, emAberto: 0, valorGanho: 0,
    quentes: 0, mornos: 0, frios: 0, meta: 0, google: 0, outraUtm: 0, semRastreio: 0,
  };
}

/** Uma linha por mês (ordem cronológica) + a linha TOTAL no fim. */
export function monthlySummary(leads: LeadX[], ctx: ExportCtx): MonthSummary[] {
  const map = new Map<string, MonthSummary>();
  const total = emptySummary("total", "TOTAL");
  for (const l of leads) {
    const key = monthKey(l.created_at);
    let m = map.get(key);
    if (!m) { m = emptySummary(key, monthLabel(key)); map.set(key, m); }
    for (const s of [m, total]) {
      s.leads++;
      const sit = leadSituation(l, ctx);
      if (sit === "Ganho") { s.ganhos++; s.valorGanho += Number(l.value ?? 0); }
      else if (sit === "Perdido") s.perdidos++;
      else s.emAberto++;
      const t = leadTemperature(l);
      if (t === "quente") s.quentes++;
      else if (t === "morno") s.mornos++;
      else if (t === "frio") s.frios++;
      const c = leadChannel(l);
      if (c === "Meta") s.meta++;
      else if (c === "Google") s.google++;
      else if (c === "Outra UTM") s.outraUtm++;
      else s.semRastreio++;
    }
  }
  const months = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
  return [...months, total];
}

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1).replace(".", ",")}%` : "0%");

export function summaryRows(sum: MonthSummary[]) {
  return sum.map((s) => ({
    Mês: s.label,
    Leads: s.leads,
    "Vendas ganhas": s.ganhos,
    Conversão: pct(s.ganhos, s.leads),
    "Valor ganho": s.valorGanho,
    Perdidos: s.perdidos,
    "Em aberto": s.emAberto,
    Quentes: s.quentes,
    Mornos: s.mornos,
    Frios: s.frios,
    Meta: s.meta,
    Google: s.google,
    "Outra UTM": s.outraUtm,
    "Sem rastreio": s.semRastreio,
  }));
}

function autoWidth(XLSX: typeof XLSXT, ws: XLSXT.WorkSheet) {
  const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
  const widths: number[] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell || cell.v == null) continue;
      widths[c] = Math.max(widths[c] ?? 10, Math.min(String(cell.v).length + 2, 60));
    }
  }
  ws["!cols"] = widths.map((w) => ({ wch: w }));
}

function csvCell(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV com ";" (abre direto no Excel em português) e BOM para os acentos. */
export function toCsv(rows: Record<string, string | number>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]!);
  const lines = [headers.map(csvCell).join(";")];
  for (const r of rows) lines.push(headers.map((h) => csvCell(r[h])).join(";"));
  return "﻿" + lines.join("\r\n");
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportPipelineLeads(opts: {
  leads: LeadX[];
  ctx: ExportCtx;
  format: "xlsx" | "csv";
  byMonth: boolean;
  filename: string;
}) {
  const sorted = [...opts.leads].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  const rows = sorted.map((l) => exportRow(l, opts.ctx, opts.byMonth));

  if (opts.format === "csv") {
    download(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }), `${opts.filename}.csv`);
    return;
  }

  const XLSX = (await import("xlsx")) as typeof XLSXT;
  const wb = XLSX.utils.book_new();
  if (opts.byMonth) {
    const ws = XLSX.utils.json_to_sheet(summaryRows(monthlySummary(sorted, opts.ctx)));
    autoWidth(XLSX, ws);
    XLSX.utils.book_append_sheet(wb, ws, "Resumo por mês");
  }
  const ws = XLSX.utils.json_to_sheet(rows);
  autoWidth(XLSX, ws);
  XLSX.utils.book_append_sheet(wb, ws, "Leads");
  XLSX.writeFile(wb, `${opts.filename}.xlsx`);
}
