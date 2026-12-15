import { useWorkspace } from "@/hooks/useWorkspace";
import { useCoreAI } from "@/hooks/useCoreAI";
import { supabase } from "@/integrations/supabase/client";
import { coreAiErrorMessage } from "@/lib/ai/ai-error";
import { CoreAIWindow, type RequestChat } from "./CoreAIWindow";
async function search(term: string, signal: AbortSignal) {
  const { data, error } = await (supabase as any)
    .rpc("core_ai_search_leads", { search_name: term })
    .abortSignal(signal);
  if (error) throw error;
  return data ?? [];
}
export function CoreAIChat() {
  const { activeOrganizationId: org } = useWorkspace();
  const enabled = useCoreAI();
  if (!enabled || org !== "bb176c8f-59db-4d67-89ba-9ef29767ae29") return null;
  async function ask(req: RequestChat) {
    const { data, error } = await supabase.functions.invoke("core-ai-chat", {
      body: { ...req, organization_id: org },
    });
    if (error) throw new Error(await coreAiErrorMessage(error));
    return data?.analysis;
  }
  return <CoreAIWindow key={org} ask={ask} search={search} />;
}
