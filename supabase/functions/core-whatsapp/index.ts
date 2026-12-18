import { createClient } from "npm:@supabase/supabase-js@2";
import { billingBlocked } from "../_shared/core-plans.ts";
import { incoming, parseMessage } from "./rules.ts";

const base=Deno.env.get("SUPABASE_URL")!;
const db=createClient(base,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const host="https://hopeful-pine-557768.hostingersite.com";
const hook=base+"/functions/v1/core-whatsapp/events";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
const reply=(data:unknown,status=200)=>Response.json(data,{headers,status});
class Problem extends Error {}
function check(value:unknown,msg="Acesso não autorizado."): asserts value {
  if(!value) throw new Problem(msg);
}
async function read(q:PromiseLike<any>){
  const {data,error}=await q;
  if(error) throw new Error("DB");
  return data;
}
async function permitted(org:string){
  const o=await read(db.from("organizations").select("status").eq("id",org).maybeSingle());
  if(o?.status!=="active") return false;
  const m=await read(db.from("modules").select("id").eq("code","atendimento").eq("active",true).single());
  const active=await read(db.from("organization_modules").select("enabled").eq("organization_id",org).eq("module_id",m.id).maybeSingle());
  if(!active?.enabled) return false;
  const subs=await read(db.from("subscriptions").select("asaas_subscription_id,billing_status,current_period_end").eq("organization_id",org));
  return subs.some((s:any)=>billingBlocked(s)) ? false : m.id;
}
async function digest(value:string){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}
async function call(instance:string,token:string,path:string,method="GET",body?:unknown){
  const res=await fetch(host+"/"+path+"/"+encodeURIComponent(instance),{
    method,redirect:"error",headers:{apikey:token,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)
  });
  if(!res.ok){
    const hint=res.status===401||res.status===403?"Revise a credencial da instância.":res.status===400?"Confira o número e a mensagem.":res.status===429?"Limite atingido.":"Confira a conexão da instância.";
    throw new Problem("Evolution API ("+res.status+") · "+hint);
  }
  return await res.json();
}
const update=(org:string,values:Record<string,unknown>)=>read(db.from("core_whatsapp").update(values).eq("organization_id",org));
const secrets=async(org:string)=>JSON.parse(await read(db.rpc("core_wa_vault",{org})));
async function ensureWebhook(instance:string,token:string,auth:string){
    const evo=(path:string,method?:string,data?:unknown)=>call(instance,token,path,method,data);
    const current=await evo("webhook/find");
    check(!current?.url || current.url===hook,"Já existe outro webhook nessa instância. Confira antes de ativar.");
    await evo("webhook/set","POST",{webhook:{url:hook,enabled:true,headers:{"x-core-hook":auth},byEvents:false,base64:false,events:["MESSAGES_UPSERT","SEND_MESSAGE"]}});
    const verified=await evo("webhook/find");
    check(verified?.enabled && verified.url===hook && verified.headers?.["x-core-hook"]===auth,"Não foi possível confirmar o webhook autenticado.");
}
async function record(org:string,message:Record<string,unknown>){
  await read(db.from("core_wa_messages").upsert({...message,organization_id:org},{onConflict:"organization_id,phone,external_id",ignoreDuplicates:true}));
}
async function sendText(c:any,token:string,number:string,text:string){
  const result=await call(c.instance,token,"message/sendText","POST",{number,text});
  check(result?.key?.id,"Envio sem confirmação. Confira o WhatsApp antes de reenviar.");
  const remote=result.key.remoteJid;
  const phone=typeof remote==="string" && /^\d{8,15}@s\.whatsapp\.net$/.test(remote)?remote.split("@")[0]:number;
  try{
    await record(c.organization_id,{phone,external_id:result.key.id,outgoing:true,body:text,sent_at:new Date().toISOString()});
  }catch{throw new Problem("A API aceitou o envio. Falha ao salvar o histórico. Evite reenviar.");}
  return phone;
}
async function event(req:Request,b:any){
  const secret=req.headers.get("x-core-hook");
  if(!secret || typeof b.instance!=="string") return reply({},401);
  const c=await read(db.from("core_whatsapp").select("*").eq("instance",b.instance).maybeSingle());
  if(!c?.configured) return reply({},401);
  const org=c.organization_id;
  const {token,auth}=await secrets(org);
  if(auth!==secret) return reply({},401);
  const message=parseMessage(b);
  if(!message || !await permitted(org)) return reply({ok:true});
  await record(org,message);
  const number=incoming(b,c);
  if(!number){
    // Fluxos iniciados pelo contato. A mensagem de ausência tem prioridade.
    const age=Date.now()-Date.parse(message.sent_at);
    const raw=b.data?.message?.conversation??b.data?.message?.extendedTextMessage?.text;
    if(b.event==="messages.upsert" && !message.outgoing && typeof raw==="string" && raw.trim().length>0 && raw.length<=70 && age>=0 && age<120000 && !(c.enabled&&Date.now()>=Date.parse(c.starts_at)&&Date.now()<Date.parse(c.ends_at))){
      const who=await digest(auth+":"+message.phone);
      const {data:answer}=await db.rpc("core_sales_reply",{org,who,mid:message.external_id,word:raw});
      if(typeof answer==="string"&&answer) await sendText(c,token,message.phone,answer);
    }
    return reply({ok:true});
  }
  const contact=await digest(auth+":"+number);
  if(!await read(db.rpc("core_wa_claim",{org,contact,expected_message:c.message}))) return reply({ok:true});
  const now=new Date().toISOString();
  try {
    await sendText(c,token,number,c.message);
  } catch {
    await update(org,{last_event:now,last_error:now});
    return reply({ok:false},502);
  }
  await update(org,{last_event:now,last_sent:now,last_error:null});
  return reply({ok:true});
}
export function leadNumber(value?:string|null){
  const raw=value?.trim()??"";
  if(!/^\+?[0-9() .-]+$/.test(raw)) return null;
  const digits=raw.replace(/\D/g,"");
  if(raw.startsWith("+")&&!digits.startsWith("55")) return /^[1-9]\d{7,14}$/.test(digits)?digits:null;
  const local=digits.length>=12 && digits.startsWith("55")?digits.slice(2):digits;
  if(raw.startsWith("+") && digits.length<12) return null;
  return /^[1-9]{2}[2-9]\d{7,8}$/.test(local) ? "55"+local : null;
}

async function kanban(b:any){
  if(typeof b.ticket!=="string" || !/^[a-f0-9-]{36}$/.test(b.ticket) ||
     typeof b.text!=="string" || !b.text.trim() || b.text.length>4096) return reply({},403);
  const item=await read(db.rpc("core_wa_stage_consume",{p_ticket:b.ticket,p_message:b.text}));
  if(!item) return reply({},403);
  const phone=leadNumber(item.phone);
  check(phone && await permitted(item.org),"Telefone ou acesso ao Atendimento inválido.");
  const c=await read(db.from("core_whatsapp").select("organization_id,instance").eq("organization_id",item.org).eq("configured",true).single());
  const {token}=await secrets(item.org);
  let address;
  try {
    const state=await call(c.instance,token,"instance/connectionState");
    check(state?.instance?.state==="open","WhatsApp desconectado. Abra Atendimento → Configurações.");
    address=await sendText(c,token,phone,b.text);
  }catch(e){
    if(e instanceof Problem) throw e;
    throw new Problem("Evolution sem confirmação ("+(e instanceof Error && e.name==="TimeoutError"?"tempo esgotado":"rede ou resposta inválida")+"). Confira o chat antes de reenviar.");
  }
  const {error}=await db.from("core_wa_links").upsert({organization_id:item.org,phone:address,lead_id:item.lead},{onConflict:"organization_id,phone",ignoreDuplicates:true});
  return reply({ok:true,linked:!error});
}

Deno.serve(async req=>{
  if(req.method==="OPTIONS") return new Response(null,{headers});
  if(req.method!=="POST") return reply({},405);
  try {
    const b=await req.json();
    if(new URL(req.url).pathname.endsWith("/events")) return await event(req,b);
    if(b?.action==="kanban") return await kanban(b);
    const bearer=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if(!bearer) return reply({},401);
    const {data:{user}}=await db.auth.getUser(bearer);
    if(!user) return reply({},401);
    const org=b.org;
    check(typeof org==="string" && /^[a-f0-9-]{36}$/.test(org));
    const c=await read(db.from("core_whatsapp").select("*").eq("organization_id",org).maybeSingle());
    if(!c) return reply({available:false});
    if(b.action==="setup"){
      check(await read(db.from("platform_admins").select("user_id").eq("user_id",user.id).maybeSingle()));
      check(typeof b.token==="string" && /^[\w.-]{16,180}$/.test(b.token),"Verifique o token da instância.");
      const state=await call(c.instance,b.token,"instance/connectionState");
      check(state?.instance?.instanceName===c.instance,"A instância não confere.");
      const secret=c.configured?(await secrets(org)).auth:crypto.randomUUID();
      await ensureWebhook(c.instance,b.token,secret);
      await read(db.rpc("core_wa_vault",{org,replacement:JSON.stringify({token:b.token,auth:secret})}));
      return reply({ok:true});
    }
    if(b.action==="admin"){
      check(await read(db.from("platform_admins").select("user_id").eq("user_id",user.id).maybeSingle()));
      return reply({available:true,configured:c.configured,instance:c.instance,enabled:c.enabled});
    }
    const member=await read(db.from("organization_members").select("role").eq("organization_id",org).eq("user_id",user.id).eq("status","active").maybeSingle());
    check(member && ["org_admin","user"].includes(member.role));
    const mod=await permitted(org);
    check(mod,"Atendimento indisponível para esta empresa.");
    if(member.role!=="org_admin"){
      check(await read(db.from("user_module_permissions").select("id").eq("organization_id",org).eq("user_id",user.id).eq("module_id",mod).eq("can_access",true).maybeSingle()));
    }
    if(b.action==="clearPreview" || b.action==="clearHistory"){
      check(member.role==="org_admin","Somente administradores da empresa podem limpar o histórico.");
      const phone=b.phone;
      check(typeof phone==="string" && /^\d{8,15}$/.test(phone),"Selecione uma conversa individual.");
      const messages=()=>db.from("core_wa_messages");
      if(b.action==="clearPreview"){
        const {data,count,error}=await messages().select("id",{count:"exact"})
          .eq("organization_id",org).eq("phone",phone).order("id",{ascending:false}).limit(1);
        check(!error && data?.[0] && count,"Não há histórico disponível para limpar.");
        return reply({through:data[0].id,count});
      }
      check(b.confirm===true && Number.isSafeInteger(b.through) && b.through>0,"Confirme a limpeza do histórico.");
      const marker=await read(messages().select("id").eq("organization_id",org).eq("phone",phone).eq("id",b.through).maybeSingle());
      check(marker,"O histórico mudou. Atualize a conversa e tente novamente.");
      // Keep messages received while the confirmation was open.
      const {count,error}=await messages().delete({count:"exact"})
        .eq("organization_id",org).eq("phone",phone).lte("id",b.through);
      check(!error && count,"Não foi possível limpar o histórico. Atualize a conversa.");
      return reply({ok:true,count});
    }
    async function requireCRM(){
      const crm=await read(db.from("modules").select("id").eq("code","crm").eq("active",true).single());
      check(await read(db.from("organization_modules").select("id").eq("organization_id",org).eq("module_id",crm.id).eq("enabled",true).maybeSingle()));
      if(member.role!=="org_admin") check(await read(db.from("user_module_permissions").select("id").eq("organization_id",org).eq("user_id",user.id).eq("module_id",crm.id).eq("can_access",true).maybeSingle()));
    }
    if(b.action==="acknowledge"){
      check(b.accept===true,"Confirme a ciência do uso da API não oficial.");
      const {error}=await db.from("core_wa_acknowledgements").insert({user_id:user.id});
      if(error && error.code!=="23505") throw new Error("DB");
      return reply({ok:true});
    }
    if(["load","send","pair","save"].includes(b.action)){
      const ack=await read(db.from("core_wa_acknowledgements").select("accepted_at").eq("user_id",user.id).maybeSingle());
      if(b.action==="load") return reply({...c,available:true,acknowledged:!!ack});
      if(b.action!=="save" || b.enabled!==false) check(ack,"Confirme o aviso da API não oficial em Atendimento.");
    }
    if(b.action==="templates"){
      return reply({items:await read(db.from("core_wa_templates").select("id,title,body").eq("organization_id",org).order("title"))});
    }
    if(["saveTemplate","deleteTemplate"].includes(b.action)){
      check(member.role==="org_admin","Somente administradores podem alterar modelos da empresa.");
      const table=()=>db.from("core_wa_templates");
      if(b.action==="deleteTemplate"){
        check(typeof b.id==="string");
        await read(table().delete().eq("organization_id",org).eq("id",b.id).select("id").single());
      } else {
        check(typeof b.title==="string" && b.title.trim() && b.title.length<=80 && typeof b.body==="string" && b.body.trim() && b.body.length<=4096,"Preencha o título e a mensagem.");
        const values={title:b.title.trim(),body:b.body.trim()};
        const mutation=b.id?table().update(values).eq("organization_id",org).eq("id",b.id):table().insert({...values,organization_id:org});
        const {error}=await mutation.select("id").single();
        check(!error,error?.code==="23505"?"Este título já está em uso.":"Não foi possível salvar o modelo.");
      }
      return reply({ok:true});
    }
    async function getRecipient(id:string){
      await requireCRM();
      const lead=await read(db.from("leads").select("id,name,phone,company,city").eq("organization_id",org).eq("id",id).maybeSingle());
      check(lead,"Lead indisponível nesta empresa.");
      const number=leadNumber(lead.phone);
      check(number,"Cadastre um telefone válido com DDD no lead.");
      const conflict=await read(db.from("core_wa_links").select("lead_id").eq("organization_id",org).eq("phone",number).maybeSingle());
      check(!conflict || conflict.lead_id===lead.id,"Este telefone está vinculado a outro lead. Confira o vínculo em Atendimento.");
      return {...lead,phone:number};
    }
    if(b.action==="recipient") return reply({lead:await getRecipient(b.leadId)});
    if(b.action==="save" && b.enabled===false){
      await update(org,{enabled:false});
      return reply({ok:true});
    }
    check(c.configured,"A administração precisa vincular o token da instância.");
    const {token,auth}=await secrets(org);
    const evo=(path:string,method?:string,data?:unknown)=>call(c.instance,token,path,method,data);
    if(b.action==="inbox"){
      const rows=await read(db.rpc("core_wa_inbox",{org,filter_text:String(b.search||"").trim().slice(0,100),skip_rows:Math.min(100000,Math.max(0,Number(b.offset)||0))}));
      return reply({items:rows.slice(0,50),more:rows.length>50});
    }
    if(["history","send","link","leads","linked"].includes(b.action)){
      const phone=b.phone;
      check(typeof phone==="string" && /^\d{8,15}$/.test(phone),"Use o número com código do país e DDD.");
      if(b.action==="history"){
        const limit=Math.max(50,Math.min(500,Number(b.limit)||50));
        const rows=await read(db.from("core_wa_messages").select("id,outgoing,body,sent_at").eq("organization_id",org).eq("phone",phone).order("sent_at",{ascending:false}).order("id",{ascending:false}).limit(limit+1));
        return reply({items:rows.slice(0,limit).reverse(),more:rows.length>limit});
      }
      if(b.action==="send"){
        check(typeof b.text==="string" && b.text.trim() && b.text.length<=4096,"Digite uma mensagem de até 4.096 caracteres.");
        const target=b.leadId?await getRecipient(b.leadId):null;
        if(target) check(target.phone===phone,"Telefone alterado. Reabra o chat antes de enviar.");
        const address=await sendText(c,token,phone,b.text.trim());
        if(target){
          const {error}=await db.from("core_wa_links").upsert({organization_id:org,phone:address,lead_id:target.id},{onConflict:"organization_id,phone",ignoreDuplicates:true});
          if(error) return reply({ok:true,warning:"Mensagem enviada. Confira o vínculo no Atendimento."});
        }
        return reply({ok:true});
      }
      await requireCRM();
      const leads=()=>db.from("leads").select("id,name,phone,city,company").eq("organization_id",org);
      const links=()=>db.from("core_wa_links");
      if(b.action==="leads"){
        const term=String(b.term??"").replace(/[^\p{L}\p{N} ]/gu,"").trim().slice(0,80);
        check(term.length>=2,"Digite pelo menos duas letras ou números.");
        return reply({items:await read(leads().or("name.ilike.%"+term+"%,phone.ilike.%"+term+"%").order("name").limit(10))});
      }
      if(b.action==="linked"){
        const link=await read(links().select("lead_id").eq("organization_id",org).eq("phone",phone).maybeSingle());
        return reply({lead:link?await read(leads().eq("id",link.lead_id).maybeSingle()):null});
      }
      if(b.lead===null) await read(links().delete().eq("organization_id",org).eq("phone",phone));
      else {
        check(await read(leads().eq("id",b.lead).maybeSingle()),"Lead indisponível para esta empresa.");
        await read(links().upsert({organization_id:org,phone,lead_id:b.lead}));
      }
      return reply({ok:true});
    }
    if(b.action==="disconnect"){
      await update(org,{enabled:false});
      await evo("instance/logout","DELETE");
      return reply({ok:true});
    }
    if(b.action==="pair"){
      const data=await evo("instance/connect");
      check(typeof data.base64==="string" && data.base64.startsWith("data:image/png;base64,"),"QR Code indisponível. Atualize o status e tente de novo.");
      return reply({qr:data.base64});
    }
    const state=(await evo("instance/connectionState")).instance?.state;
    if(b.action==="status"){
      let phone=null;
      if(state==="open"){
        try {
          const list=await fetch(host+"/instance/fetchInstances?instanceName="+encodeURIComponent(c.instance),{headers:{apikey:token},redirect:"error",signal:AbortSignal.timeout(4000)});
          if(list.ok) phone=(await list.json()).find((i:any)=>i.name===c.instance)?.ownerJid?.split("@")[0]??null;
        } catch { /* O token pode permitir apenas consultar a conexão. */ }
      }
      return reply({state,phone});
    }
    check(b.action==="save" && b.enabled===true);
    check(state==="open","Conecte o aparelho primeiro.");
    const start=Date.parse(b.start),end=Date.parse(b.end);
    check(start<end && end>Date.now(),"Confira o início e o retorno. O término deve estar no futuro.");
    check(typeof b.message==="string" && b.message.trim() && b.message.length<=1500,"Escreva uma mensagem de até 1.500 caracteres.");
    await ensureWebhook(c.instance,token,auth);
    await update(org,{enabled:true,starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString(),message:b.message.trim()});
    return reply({ok:true});
  } catch(e){
    if(e instanceof Problem) return reply({error:e.message});
    return reply({error:"Falha ao consultar o serviço. Tente novamente."},500);
  }
});
