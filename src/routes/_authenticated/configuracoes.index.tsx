import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "@/hooks/useWorkspace";
import { supabase } from "@/integrations/supabase/client";
export const Route=createFileRoute("/_authenticated/configuracoes/")({component:SettingsHome});
function SettingsHome(){
 const {activeOrganization:org,role}=useWorkspace();
 const {data:user}=useQuery({queryKey:["settings-current-user"],queryFn:async()=>{const {data,error}=await supabase.auth.getUser();if(error)throw error;return data.user;}});
 return <main className="mx-auto w-full max-w-6xl space-y-6 p-6"><h1 className="text-2xl font-bold">Configurações gerais</h1><div className="grid gap-5 md:grid-cols-2"><section className="rounded-xl border bg-card p-6 space-y-3"><h2 className="font-semibold">Dados da empresa</h2><p>Empresa: {org?.name??"Não informada"}</p><p>Identificador: {org?.slug??"Não informado"}</p><p>Status: {org?.status??"Não informado"}</p><p>Módulos: {org?.modules.join(", ")||"Não informado"}</p></section><section className="rounded-xl border bg-card p-6 space-y-3"><h2 className="font-semibold">Dados da conta</h2><p>Nome: {user?.user_metadata?.full_name??user?.user_metadata?.name??"Não informado"}</p><p>E-mail: {user?.email??"Não informado"}</p><p>Perfil de acesso: {role??"Não informado"}</p><p>Vencimento do teste: {org?.trialExpiresAt?new Date(org.trialExpiresAt).toLocaleDateString("pt-BR"):"Não aplicável"}</p></section></div></main>;
}
