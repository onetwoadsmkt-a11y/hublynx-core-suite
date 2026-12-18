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
  const {data:status,error}=await db.rpc("core_wa_stage_reserve",{
    p_org:org,p_run:runId,p_lead:lead.id,p_stage:a.stage_id,p_pass:lead.stage_entered_at,p_phone:lead.phone,p_action:template
  });
  if(status==="limited") throw new Error("limite contra disparos em massa atingido. Sem reenvio automático");
  if(error || status!=="ok") throw new Error("envio bloqueado por permissão, etapa ou duplicidade");
  const secret=await db.rpc("core_wa_vault",{org});
  if(secret.error || !secret.data) throw new Error("instância indisponível");
  let result;
  try {
    const res=await fetch("https://hopeful-pine-557768.hostingersite.com/message/sendText/"+encodeURIComponent(channel.data.instance),{
      method:"POST",redirect:"error",headers:{"Content-Type":"application/json",apikey:JSON.parse(secret.data).token},
      body:JSON.stringify({number,text}),signal:AbortSignal.timeout(12000)
    });
    if(!res.ok) throw new Error();
    result=await res.json();
    if(!result?.key?.id) throw new Error();
  }catch{throw new Error("envio sem confirmação. Confira a conversa antes de reenviar");}
  const remote=result.key.remoteJid;
  const phone=typeof remote==="string" && /^\d{8,15}@s\.whatsapp\.net$/.test(remote)?remote.split("@")[0]:number;
  const saved=await db.from("core_wa_messages").upsert({
    organization_id:org,phone,external_id:result.key.id,outgoing:true,body:text,sent_at:new Date().toISOString()
  },{onConflict:"organization_id,phone,external_id",ignoreDuplicates:true});
  if(saved.error) return "WhatsApp aceito pela API. Confira o histórico";
  await db.from("core_wa_links").upsert({organization_id:org,phone,lead_id:lead.id},{onConflict:"organization_id,phone",ignoreDuplicates:true});
  return "WhatsApp individual aceito pela API";
}
