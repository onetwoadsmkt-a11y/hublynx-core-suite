import { billingBlocked } from "@/lib/billing/plans";
import { leadNumber, renderTemplate, type Automation, type LeadFacts } from "./rules";

// Called only by the Kanban engine, with a single claimed run. Never accepts a destination list.
export async function sendStageMessage(db:any, a:Automation, runId:string, lead:LeadFacts, template:string){
  const number=leadNumber(lead.phone);
  if(!number) throw new Error("telefone inválido ou ausente");
  if(!lead.stage_entered_at || a.stage_id!==lead.stage_id) throw new Error("entrada não confirmada");
  const org=a.organization_id;
  const [stage,owner,sub,channel]=await Promise.all([
    db.from("pipeline_stages").select("name,pipelines(name)").eq("id",a.stage_id).eq("organization_id",org).single(),
    db.from("profiles").select("full_name").eq("id",a.owner_id).maybeSingle(),
    db.from("subscriptions").select("asaas_subscription_id,billing_status,current_period_end").eq("organization_id",org),
    db.from("core_whatsapp").select("instance").eq("organization_id",org).eq("configured",true).maybeSingle(),
  ]);
  if(!channel.data || sub.error || sub.data.some((s:any)=>billingBlocked(s))) throw new Error("WhatsApp indisponível para a empresa");
  const text=renderTemplate(template,lead,{etapa:stage.data?.name,pipeline:stage.data?.pipelines?.name,responsavel:owner.data?.full_name}).trim();
  if(!text || text.length>4096) throw new Error("mensagem vazia ou longa demais");
  const {data:reservation,error}=await db.rpc("core_wa_stage_prepare",{
    p_org:org,p_run:runId,p_lead:lead.id,p_stage:a.stage_id,p_pass:lead.stage_entered_at,p_phone:lead.phone,p_action:template,p_message:text
  });
  if(reservation?.status==="limited") throw new Error("limite contra disparos em massa atingido. Sem reenvio automático");
  if(error || reservation?.status!=="ok" || !reservation.ticket) throw new Error("envio bloqueado por permissão, etapa ou duplicidade");

  // O destinatário é resolvido no banco. Não encaminhar o telefone nem a chave de acesso.
  const {data,error:transport}=await db.functions.invoke("core-whatsapp",{
    body:{action:"kanban",ticket:reservation.ticket,text}
  });
  if(transport) throw new Error("Atendimento sem confirmação ("+(transport.context?.status??"rede")+"). Verifique a conversa antes de reenviar.");
  if(!data?.ok) throw new Error(data?.error || "O Atendimento não confirmou o envio.");
  return data.linked?"WhatsApp individual aceito pela API":"WhatsApp aceito pela API. Confira o vínculo do lead.";
}
