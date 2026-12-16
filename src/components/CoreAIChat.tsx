import { useWorkspace } from "@/hooks/useWorkspace";
import { useCoreAI } from "@/hooks/useCoreAI";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { supabase } from "@/integrations/supabase/client";
import { coreAiErrorMessage } from "@/lib/ai/ai-error";
import { CoreAIWindow, type RequestChat, type RespostaChat } from "./CoreAIWindow";
import type { Catalogo, FiltrosLista, LeadLinha } from "./core-ai/lista";
import type { Radar } from "./core-ai/radar";
import type { Avaliacao } from "./core-ai/AvaliarResposta";
import { fetchAllRows } from "@/lib/supabase-paging";
import {
  montarProjetos, montarTarefas, resumoProjetos, resumoTarefas,
  type PedidoOperacao, type ProjetoBase, type TarefaBase,
} from "./core-ai/operacao";
async function search(term: string, signal: AbortSignal) {
  const { data, error } = await (supabase as any)
    .rpc("core_ai_lookup", { search_name: term })
    .abortSignal(signal);
  if (error) throw error;
  return data ?? [];
}
export function CoreAIChat() {
  const { activeOrganizationId: org } = useWorkspace();
  const enabled = useCoreAI();
  const { isOrgAdmin } = useOrgAccess();
  if (!enabled || org !== "bb176c8f-59db-4d67-89ba-9ef29767ae29") return null;
  async function ask(req: RequestChat) {
    const { data, error } = await supabase.functions.invoke("core-ai-chat", {
      body: { ...req, organization_id: org },
    });
    if (error) throw new Error(await coreAiErrorMessage(error));
    return (data ?? {}) as RespostaChat;
  }
  async function listar(filtros: FiltrosLista): Promise<LeadLinha[]> {
    const { data, error } = await (supabase as any).rpc("core_ai_list_leads", { p_org: org, filtros });
    if (error) {
      if (/core_ai_list_leads|function|does not exist/i.test(error.message ?? ""))
        throw new Error("Lista de leads indisponível: rode a migração 48 no Supabase.");
      throw new Error("Não foi possível buscar os leads. Tente novamente.");
    }
    return (data ?? []).map((r: LeadLinha) => ({ ...r, valor: r.valor == null ? null : Number(r.valor), pontuacao: r.pontuacao == null ? null : Number(r.pontuacao), total: Number(r.total) }));
  }
  async function radar(): Promise<Radar> {
    const { data, error } = await (supabase as any).rpc("core_ai_attention_radar", { p_org: org });
    if (error || !data)
      throw new Error("Não foi possível consultar o Radar de Atendimento. Nenhum total foi confirmado.");
    return data as Radar;
  }
  async function catalogo(): Promise<Catalogo> {
    const { data } = await (supabase as any).rpc("core_ai_list_catalog", { p_org: org });
    return data ?? [];
  }
  async function ajuda(pergunta: string) {
    // a Central de ajuda (65 KB) só carrega quando alguém pergunta "como faço…"
    const [{ HELP_CATEGORIES }, { buscarAjuda }] = await Promise.all([
      import("@/lib/help/articles"),
      import("./core-ai/ajuda"),
    ]);
    const temas = HELP_CATEGORIES.filter((c) => c.access !== "admin" || isOrgAdmin);
    return buscarAjuda(temas, pergunta);
  }
  async function operacao(pedido: PedidoOperacao) {
    const db = supabase as any;
    const [projetos, tarefas] = await Promise.all([
      fetchAllRows<ProjetoBase>(() =>
        db.from("projects").select("id,name,status,progress,due_date,manager_id").eq("organization_id", org).order("name"),
      ),
      fetchAllRows<TarefaBase>(() =>
        db
          .from("tasks")
          .select("id,title,status,due_date,project_id,assignee_id,responsible_type")
          .eq("organization_id", org)
          .not("status", "in", "(concluido,cancelado)")
          .order("id"),
      ),
    ]);
    const ids = [...new Set([...projetos.map((p) => p.manager_id), ...tarefas.map((t) => t.assignee_id)].filter(Boolean))] as string[];
    const nomes: Record<string, string> = {};
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await db.from("profiles").select("id,full_name").in("id", ids.slice(i, i + 200));
      for (const r of data ?? []) if (r.full_name) nomes[r.id] = r.full_name;
    }
    if (pedido.tipo === "projetos") {
      const linhas = montarProjetos(projetos, tarefas, nomes, pedido.filtro);
      return { texto: resumoProjetos(pedido.filtro, linhas), projetos: linhas };
    }
    const nomesProj = Object.fromEntries(projetos.map((p) => [p.id, p.name]));
    const linhas = montarTarefas(tarefas, nomesProj, nomes, pedido.filtro);
    return { texto: resumoTarefas(pedido.filtro, linhas), tarefas: linhas };
  }
  async function avaliar(a: Avaliacao) {
    const { error } = await (supabase as any).from("core_ai_feedback").insert({
      organization_id: org,
      pergunta: a.pergunta.slice(0, 2000),
      resposta: a.resposta.slice(0, 6000),
      modulo: a.modulo?.slice(0, 40) ?? null,
      util: a.util,
      comentario: a.comentario?.slice(0, 1000) ?? null,
    });
    if (error) throw new Error(error.message);
  }
  return (
    <CoreAIWindow key={org} ask={ask} search={search} listar={listar} catalogo={catalogo} ajuda={ajuda} operacao={operacao} avaliar={avaliar} radar={radar} />
  );
}
