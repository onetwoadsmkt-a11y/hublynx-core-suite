import { createFileRoute } from "@tanstack/react-router";
import { ModulePlaceholder } from "@/components/ModulePlaceholder";
import { CoreAIKnowledge } from "@/components/CoreAIKnowledge";
import { useWorkspace } from "@/hooks/useWorkspace";
export const Route = createFileRoute("/_authenticated/configuracoes/")({component: SettingsHome});
function SettingsHome(){const {activeOrganizationId}=useWorkspace();return activeOrganizationId==="bb176c8f-59db-4d67-89ba-9ef29767ae29"?<CoreAIKnowledge key={activeOrganizationId}/>:<ModulePlaceholder title="Configurações" description="Perfil, empresa, usuários e preferências."/>;}
