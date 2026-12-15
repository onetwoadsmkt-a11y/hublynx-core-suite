import { useOrgAccess } from "@/hooks/useOrgAccess";

/** Core AI liberado na empresa aberta (módulo "core_ai"; antes da migração 42, só a Valesafe). */
export function useCoreAI() {
  const org = useOrgAccess();
  return !org.isLoading && !!org.activeOrg && org.hasModule("core_ai");
}
