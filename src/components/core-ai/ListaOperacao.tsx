import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { ProjetoLinha, TarefaLinha } from "./operacao";

const STATUS: Record<string, string> = {
  planejamento: "Planejamento", ativo: "Em andamento", aguardando_cliente: "Aguardando cliente", em_pausa: "Em pausa",
  concluido: "Concluído", cancelado: "Cancelado",
};
const data = (v: string | null) => (v ? new Date(v.length === 10 ? v + "T12:00:00Z" : v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "sem prazo");

export function ListaProjetos({ linhas }: { linhas: ProjetoLinha[] }) {
  const [vis, setVis] = useState(30);
  if (!linhas.length) return null;
  return (
    <div className="mt-2 space-y-2">
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {linhas.slice(0, vis).map((p) => (
          <li key={p.id} className="bg-white px-3 py-2">
            <a href={`/projetos/${p.id}`} className="flex items-center gap-1 font-semibold text-[#00594d] hover:underline">
              {p.nome} <ArrowUpRight size={13} />
            </a>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
              <span className="rounded bg-slate-100 px-1.5 py-px">{STATUS[p.status] ?? p.status}</span>
              <span>{p.progresso}% concluído</span>
              <span className={p.prazoVencido ? "font-semibold text-red-700" : ""}>· prazo {data(p.prazo)}</span>
              {p.gestor && <span>· {p.gestor}</span>}
            </div>
            <div className="mt-0.5 text-[11px]">
              {p.atrasadas ? (
                <span className="font-semibold text-red-700">
                  {p.atrasadas} {p.atrasadas === 1 ? "tarefa atrasada" : "tarefas atrasadas"}
                  {p.atrasadasCliente ? ` (${p.atrasadasCliente} do cliente)` : ""} · maior atraso {p.maiorAtraso} d
                </span>
              ) : (
                <span className="text-emerald-700">Sem tarefas atrasadas</span>
              )}
              <span className="text-slate-500"> · {p.abertas} {p.abertas === 1 ? "aberta" : "abertas"}{p.hoje ? ` · ${p.hoje} vencem hoje` : ""}</span>
            </div>
          </li>
        ))}
      </ul>
      {vis < linhas.length && (
        <button type="button" onClick={() => setVis(vis + 50)} className="w-full rounded-lg border border-slate-200 py-1.5 text-xs font-semibold text-emerald-800">
          Mostrar mais ({linhas.length - vis})
        </button>
      )}
    </div>
  );
}

export function ListaTarefas({ linhas }: { linhas: TarefaLinha[] }) {
  const [vis, setVis] = useState(30);
  if (!linhas.length) return null;
  return (
    <div className="mt-2 space-y-2">
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {linhas.slice(0, vis).map((t) => (
          <li key={t.id} className="bg-white px-3 py-2">
            <a href={t.projetoId ? `/projetos/${t.projetoId}?aba=etapas&tarefa=${t.id}` : `/tarefas?task=${t.id}`}
              className="font-semibold text-[#00594d] hover:underline">
              {t.titulo}
            </a>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
              {t.projeto && <span>{t.projeto}</span>}
              <span>· {t.cliente ? "do cliente" : t.responsavel ?? "sem responsável"}</span>
              <span className={t.atrasoDias != null ? "font-semibold text-red-700" : t.hoje ? "font-semibold text-amber-700" : ""}>
                · {t.atrasoDias != null ? (t.atrasoDias === 0 ? "atrasada hoje" : `atrasada há ${t.atrasoDias} ${t.atrasoDias === 1 ? "dia" : "dias"}`) : t.hoje ? "vence hoje" : `prazo ${data(t.prazo)}`}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {vis < linhas.length && (
        <button type="button" onClick={() => setVis(vis + 50)} className="w-full rounded-lg border border-slate-200 py-1.5 text-xs font-semibold text-emerald-800">
          Mostrar mais ({linhas.length - vis})
        </button>
      )}
    </div>
  );
}
