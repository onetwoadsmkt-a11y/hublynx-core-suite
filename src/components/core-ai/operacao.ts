/**
 * Core AI · listas de projetos e de tarefas montadas pelo próprio Core (sem IA, sem gastar análise):
 * "quais projetos estão em andamento?", "projetos atrasados", "quais tarefas estão atrasadas?",
 * "tarefas que vencem hoje", "tarefas atrasadas do cliente". Atraso pela regra única do Core
 * (isOverdue/isDueToday). Puro e testado.
 */
import { dueDayKey, isDueToday, isOverdue, overdueDays } from "@/lib/tasks/pending";
import { norm } from "./lista";

export type PedidoOperacao = { tipo: "projetos" | "tarefas"; filtro: string };

const LISTAR = /\b(quais|qual|quantos|quantas|liste|listar|lista|mostre|mostra|mostrar|traga|exiba|me (?:passe|passa|de|da|mostre)|quero ver|ver os|ver as|relacao)\b/;

export function pedeOperacao(texto: string): PedidoOperacao | null {
  const q = " " + norm(texto) + " ";
  if (/ (analise|analisar|analisa|estrategia|por que|diagnostico|como melhorar) /.test(q)) return null;
  if (!LISTAR.test(q) || / leads? /.test(q)) return null;
  if (/ projetos? /.test(q) && !/ tarefas? /.test(q)) {
    const filtro =
      / (atrasad[oa]s?|com atraso|vencid[oa]s?|prazo vencido) /.test(q) ? "atrasados"
      : / (conclu[iu]d[oa]s|finalizad[oa]s|entregues) /.test(q) ? "concluidos"
      : / (pausad[oa]s|em pausa|parad[oa]s) /.test(q) ? "pausados"
      : / (aguardando (o )?cliente) /.test(q) ? "aguardando_cliente"
      : / (planejamento) /.test(q) ? "planejamento"
      : / (todos) /.test(q) ? "todos"
      : "andamento";
    return { tipo: "projetos", filtro };
  }
  if (/ tarefas? /.test(q)) {
    const filtro =
      / (hoje|do dia|de hoje|vencem hoje) /.test(q) ? "hoje"
      : / (do cliente|cliente) /.test(q) ? "cliente"
      : / (sem prazo|sem data) /.test(q) ? "sem_prazo"
      : / (sem responsavel|sem dono) /.test(q) ? "sem_responsavel"
      : / (semana|proximos 7 dias|proximos dias) /.test(q) ? "semana"
      : / (abertas|pendentes|em aberto) /.test(q) && !/ atrasad/.test(q) ? "abertas"
      : "atrasadas";
    return { tipo: "tarefas", filtro };
  }
  return null;
}

export type ProjetoBase = { id: string; name: string; status: string | null; progress: number | null; due_date: string | null; manager_id: string | null };
export type TarefaBase = {
  id: string; title: string | null; status: string | null; due_date: string | null; project_id: string | null;
  assignee_id: string | null; responsible_type?: string | null;
};
export type ProjetoLinha = {
  id: string; nome: string; status: string; progresso: number; prazo: string | null; prazoVencido: boolean;
  gestor: string | null; abertas: number; atrasadas: number; atrasadasCliente: number; hoje: number; maiorAtraso: number | null;
};
export type TarefaLinha = {
  id: string; titulo: string; projetoId: string | null; projeto: string | null; prazo: string | null; atrasoDias: number | null;
  hoje: boolean; cliente: boolean; responsavel: string | null; status: string;
};

const FIM = new Set(["concluido", "cancelado"]);
const PAUSA = new Set(["em_pausa", "pausado"]);

export function montarProjetos(projetos: ProjetoBase[], tarefas: TarefaBase[], nomes: Record<string, string>, filtro: string, agora = new Date()): ProjetoLinha[] {
  const hojeKey = dueDayKey(agora.toISOString())!;
  const porProjeto = new Map<string, TarefaBase[]>();
  for (const t of tarefas) if (t.project_id && !FIM.has(t.status ?? "")) porProjeto.set(t.project_id, [...(porProjeto.get(t.project_id) ?? []), t]);
  const linhas = projetos.map((p) => {
    const ts = porProjeto.get(p.id) ?? [];
    const atr = ts.filter((t) => isOverdue(t, agora));
    const dias = atr.map((t) => overdueDays(t, agora) ?? 0);
    return {
      id: p.id, nome: p.name, status: p.status ?? "", progresso: Math.round(Number(p.progress ?? 0)), prazo: p.due_date,
      prazoVencido: !!p.due_date && !FIM.has(p.status ?? "") && p.due_date.slice(0, 10) < hojeKey,
      gestor: p.manager_id ? nomes[p.manager_id] ?? null : null,
      abertas: ts.length, atrasadas: atr.length, atrasadasCliente: atr.filter((t) => t.responsible_type === "cliente").length,
      hoje: ts.filter((t) => isDueToday(t, agora)).length, maiorAtraso: dias.length ? Math.max(...dias) : null,
    };
  });
  const ativos = (l: ProjetoLinha) => !FIM.has(l.status) && !PAUSA.has(l.status);
  const filtrado = linhas.filter((l) =>
    filtro === "todos" ? true
    : filtro === "concluidos" ? l.status === "concluido"
    : filtro === "pausados" ? PAUSA.has(l.status)
    : filtro === "aguardando_cliente" || filtro === "planejamento" ? l.status === filtro
    : filtro === "atrasados" ? ativos(l) && (l.atrasadas > 0 || l.prazoVencido)
    : ativos(l),
  );
  return filtrado.sort((a, b) => b.atrasadas - a.atrasadas || (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999") || a.nome.localeCompare(b.nome));
}

export function montarTarefas(tarefas: TarefaBase[], projetos: Record<string, string>, nomes: Record<string, string>, filtro: string, agora = new Date()): TarefaLinha[] {
  const em7 = new Date(agora.getTime() + 7 * 86_400_000).toISOString();
  const abertas = tarefas.filter((t) => !FIM.has(t.status ?? ""));
  const sel = abertas.filter((t) =>
    filtro === "hoje" ? isDueToday(t, agora)
    : filtro === "cliente" ? t.responsible_type === "cliente" && isOverdue(t, agora)
    : filtro === "sem_prazo" ? !t.due_date
    : filtro === "sem_responsavel" ? !t.assignee_id && t.responsible_type !== "cliente"
    : filtro === "semana" ? !!t.due_date && !isOverdue(t, agora) && t.due_date <= em7
    : filtro === "abertas" ? true
    : isOverdue(t, agora),
  );
  return sel
    .map((t) => ({
      id: t.id, titulo: t.title || "(sem título)", projetoId: t.project_id, projeto: t.project_id ? projetos[t.project_id] ?? null : null,
      prazo: t.due_date, atrasoDias: overdueDays(t, agora), hoje: isDueToday(t, agora), cliente: t.responsible_type === "cliente",
      responsavel: t.assignee_id ? nomes[t.assignee_id] ?? null : null, status: t.status ?? "",
    }))
    .sort((a, b) => (b.atrasoDias ?? -1) - (a.atrasoDias ?? -1) || (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999"));
}

const ROTULO_P: Record<string, string> = {
  andamento: "em andamento", atrasados: "em andamento com atraso", concluidos: "concluídos", pausados: "em pausa",
  aguardando_cliente: "aguardando o cliente", planejamento: "em planejamento", todos: "(todos)",
};
const ROTULO_T: Record<string, string> = {
  atrasadas: "atrasadas", hoje: "que vencem hoje", cliente: "atrasadas do cliente", sem_prazo: "sem prazo",
  sem_responsavel: "sem responsável", semana: "dos próximos 7 dias", abertas: "abertas",
};

export function resumoProjetos(filtro: string, l: ProjetoLinha[]) {
  if (!l.length) return `Nenhum projeto ${ROTULO_P[filtro] ?? ""}.`;
  const atr = l.filter((x) => x.atrasadas > 0).length;
  const venc = l.filter((x) => x.prazoVencido).length;
  return `**${l.length} ${l.length === 1 ? "projeto" : "projetos"} ${ROTULO_P[filtro] ?? ""}**${atr ? ` · ${atr} com tarefas atrasadas` : ""}${venc ? ` · ${venc} com prazo vencido` : ""}.\nToque no nome para abrir o projeto. Para uma análise com recomendações, peça "Analise os projetos".`;
}
export function resumoTarefas(filtro: string, l: TarefaLinha[]) {
  if (!l.length) return `Nenhuma tarefa ${ROTULO_T[filtro] ?? ""}. 🎉`;
  const proj = new Set(l.map((t) => t.projeto).filter(Boolean)).size;
  return `**${l.length} ${l.length === 1 ? "tarefa" : "tarefas"} ${ROTULO_T[filtro] ?? ""}**${proj ? ` em ${proj} ${proj === 1 ? "projeto" : "projetos"}` : ""}.\nToque na tarefa para abrir no projeto.`;
}
