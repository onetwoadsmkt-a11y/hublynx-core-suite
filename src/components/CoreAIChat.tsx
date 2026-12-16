import { useWorkspace } from "@/hooks/useWorkspace";
import { useCoreAI } from "@/hooks/useCoreAI";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { supabase } from "@/integrations/supabase/client";
import { coreAiErrorMessage } from "@/lib/ai/ai-error";
import { CoreAIWindow, type RequestChat } from "./CoreAIWindow";
import type { Catalogo, FiltrosLista, LeadLinha } from "./core-ai/lista";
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
    return data?.analysis;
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
  return <CoreAIWindow key={org} ask={ask} search={search} listar={listar} catalogo={catalogo} ajuda={ajuda} />;
}
