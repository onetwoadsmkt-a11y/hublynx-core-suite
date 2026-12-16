import { useState } from "react";
import { ChevronDown, ChevronUp, FileSpreadsheet, FileText, MessageCircle, Sparkles } from "lucide-react";
import { openLeadCard } from "@/components/pipeline/LeadCardHost";
import { rotuloTemp, type LeadLinha } from "./lista";

const data = (v: string | null) => (v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const dataHora = (v: string | null) =>
  v ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "";
const brl = (v: number | null) => (v ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "");
const whats = (tel: string | null) => {
  const d = (tel ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return "https://wa.me/" + (d.length <= 11 ? "55" + d : d);
};
const TEMP_COR: Record<string, string> = {
  quente: "bg-red-100 text-red-800",
  morno: "bg-amber-100 text-amber-800",
  frio: "bg-sky-100 text-sky-800",
  nutricao: "bg-violet-100 text-violet-800",
};

/** Linhas para Excel/CSV (mesmas colunas da tela). */
export function linhasParaPlanilha(linhas: LeadLinha[]) {
  return linhas.map((l) => ({
    Nome: l.nome,
    Telefone: l.telefone ?? "",
    "E-mail": l.email ?? "",
    Funil: l.funil ?? "",
    Etapa: l.etapa ?? "",
    Situação: l.situacao,
    Classificação: rotuloTemp(l.classificacao),
    Pontuação: l.pontuacao ?? "",
    Origem: l.origem ?? "",
    Campanha: l.campanha ?? "",
    Valor: l.valor ?? "",
    Cidade: l.cidade ?? "",
    UF: l.estado ?? "",
    Entrada: data(l.entrada),
    "Último contato": dataHora(l.ultimo_contato),
    "Próxima ação": l.proxima_acao ?? "",
    "Próxima ação em": dataHora(l.proxima_acao_em),
    "Ação vencida": l.acao_vencida ? "Sim" : "",
    "Dias na etapa": l.dias_na_etapa ?? "",
  }));
}

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const nomeArquivo = (ext: string) => `core-ai-leads-${new Date().toISOString().slice(0, 10)}.${ext}`;

async function exportar(linhas: LeadLinha[], formato: "xlsx" | "csv") {
  const rows = linhasParaPlanilha(linhas);
  if (formato === "csv") {
    const cel = (v: unknown) => {
      const s = String(v ?? "");
      return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const cab = Object.keys(rows[0] ?? {});
    const txt = "﻿" + [cab.join(";"), ...rows.map((r) => cab.map((h) => cel((r as Record<string, unknown>)[h])).join(";"))].join("\r\n");
    baixar(new Blob([txt], { type: "text/csv;charset=utf-8" }), nomeArquivo("csv"));
    return;
  }
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = Object.keys(rows[0] ?? {}).map((k) => ({ wch: k === "Nome" || k === "Próxima ação" ? 32 : 16 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Leads");
  XLSX.writeFile(wb, nomeArquivo("xlsx"));
}

/** Resultado de lista no chat do Core AI: cartões compactos, detalhes ao tocar, abrir card, exportar. */
export function ListaLeads({ linhas, onAnalisar }: { linhas: LeadLinha[]; onAnalisar?: (l: LeadLinha) => void }) {
  const [vis, setVis] = useState(30);
  const [aberto, setAberto] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);
  if (!linhas.length) return null;
  const run = async (f: "xlsx" | "csv") => {
    setBaixando(true);
    try {
      await exportar(linhas, f);
    } finally {
      setBaixando(false);
    }
  };
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={baixando} onClick={() => run("xlsx")}
          className="flex items-center gap-1 rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40">
          <FileSpreadsheet size={13} /> Excel ({linhas.length})
        </button>
        <button type="button" disabled={baixando} onClick={() => run("csv")}
          className="flex items-center gap-1 rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40">
          <FileText size={13} /> CSV
        </button>
      </div>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {linhas.slice(0, vis).map((l) => {
          const wa = whats(l.telefone);
          const exp = aberto === l.id;
          return (
            <li key={l.id} className="bg-white px-3 py-2">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => openLeadCard(l.id)}
                    className="text-left font-semibold text-[#00594d] underline-offset-2 hover:underline" title="Abrir o card do lead">
                    {l.nome || "(sem nome)"}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
                    <span>{l.etapa ?? "sem etapa"}</span>
                    {l.classificacao && (
                      <span className={"rounded px-1.5 py-px font-semibold " + (TEMP_COR[l.classificacao] ?? "bg-slate-100")}>{rotuloTemp(l.classificacao)}</span>
                    )}
                    {l.pontuacao != null && (
                      <span className="rounded bg-emerald-50 px-1.5 py-px font-semibold text-emerald-800" title="Pontuação do lead scoring">
                        {Math.round(l.pontuacao)} pts
                      </span>
                    )}
                    {l.situacao !== "aberto" && <span className="rounded bg-slate-100 px-1.5 py-px">{l.situacao}</span>}
                    {l.dias_na_etapa != null && <span>· {l.dias_na_etapa} d na etapa</span>}
                  </div>
                  <div className={"mt-0.5 text-[11px] " + (l.acao_vencida ? "font-semibold text-red-700" : "text-slate-500")}>
                    {l.proxima_acao || l.proxima_acao_em
                      ? `${l.acao_vencida ? "Vencida · " : "Próxima: "}${[l.proxima_acao, dataHora(l.proxima_acao_em)].filter(Boolean).join(" · ")}`
                      : "Sem próxima ação"}
                  </div>
                </div>
                {wa && (
                  <a href={wa} target="_blank" rel="noreferrer" title="WhatsApp" aria-label={"WhatsApp de " + l.nome}
                    className="rounded-md p-1.5 text-emerald-700 hover:bg-emerald-50">
                    <MessageCircle size={16} />
                  </a>
                )}
                <button type="button" aria-label={exp ? "Fechar detalhes" : "Ver detalhes"} aria-expanded={exp}
                  onClick={() => setAberto(exp ? null : l.id)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100">
                  {exp ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              </div>
              {exp && (
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-lg bg-slate-50 p-2 text-[11px]">
                  {([
                    ["Telefone", l.telefone],
                    ["E-mail", l.email],
                    ["Funil", l.funil],
                    ["Origem", l.origem],
                    ["Campanha", l.campanha],
                    ["Valor", brl(l.valor)],
                    ["Local", [l.cidade, l.estado].filter(Boolean).join(" / ")],
                    ["Entrada", data(l.entrada)],
                    ["Último contato", dataHora(l.ultimo_contato) || "sem registro"],
                  ] as [string, string | null][])
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-slate-500">{k}</dt>
                        <dd className="break-words text-slate-800">{v}</dd>
                      </div>
                    ))}
                  {onAnalisar && (
                    <div className="col-span-2 mt-1">
                      <button type="button" onClick={() => onAnalisar(l)}
                        className="flex items-center gap-1 font-semibold text-emerald-800 underline">
                        <Sparkles size={12} /> Conversar sobre este lead
                      </button>
                    </div>
                  )}
                </dl>
              )}
            </li>
          );
        })}
      </ul>
      {vis < linhas.length && (
        <button type="button" onClick={() => setVis(vis + 50)} className="w-full rounded-lg border border-slate-200 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50">
          Mostrar mais ({linhas.length - vis})
        </button>
      )}
    </div>
  );
}
