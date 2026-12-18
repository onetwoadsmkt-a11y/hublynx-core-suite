import { createClient } from "npm:@supabase/supabase-js@2";
import { billingBlocked } from "../_shared/core-plans.ts";
import { incoming } from "./rules.ts";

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
  if(!res.ok) throw new Problem("Evolution API ("+res.status+"). Confira a instância e o token.");
  return await res.json();
}
const update=(org:string,values:Record<string,unknown>)=>read(db.from("core_whatsapp").update(values).eq("organization_id",org));
const secrets=async(org:string)=>JSON.parse(await read(db.rpc("core_wa_vault",{org})));
async function event(req:Request,b:any){
  const secret=req.headers.get("x-core-hook");
  if(!secret || typeof b.instance!=="string") return reply({},401);
  const c=await read(db.from("core_whatsapp").select("*").eq("instance",b.instance).maybeSingle());
  if(!c?.configured) return reply({},401);
  const org=c.organization_id;
  const {token,auth}=await secrets(org);
  if(auth!==secret) return reply({},401);
  const number=incoming(b,c);
  if(!number || !await permitted(org)) return reply({ok:true});
  const contact=await digest(auth+":"+number);
  if(!await read(db.rpc("core_wa_claim",{org,contact,expected_message:c.message}))) return reply({ok:true});
  const now=new Date().toISOString();
  try {
    await call(c.instance,token,"message/sendText","POST",{number,text:c.message});
  } catch {
    await update(org,{last_event:now,last_error:now});
    return reply({ok:false},502);
  }
  await update(org,{last_event:now,last_sent:now,last_error:null});
  return reply({ok:true});
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS") return new Response(null,{headers});
  if(req.method!=="POST") return reply({},405);
  try {
    const b=await req.json();
    if(new URL(req.url).pathname.endsWith("/events")) return await event(req,b);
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
      await read(db.rpc("core_wa_vault",{org,replacement:JSON.stringify({token:b.token,auth:crypto.randomUUID()})}));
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
    if(b.action==="load") return reply({...c,available:true});
    if(b.action==="save" && b.enabled===false){
      await update(org,{enabled:false});
      return reply({ok:true});
    }
    check(c.configured,"A administração precisa vincular o token da instância.");
    const {token,auth}=await secrets(org);
    const evo=(path:string,method?:string,data?:unknown)=>call(c.instance,token,path,method,data);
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
    const current=await evo("webhook/find");
    check(!current?.url || current.url===hook,"Já existe outro webhook nessa instância. Confira antes de ativar.");
    await evo("webhook/set","POST",{webhook:{url:hook,enabled:true,headers:{"x-core-hook":auth},byEvents:false,base64:false,events:["MESSAGES_UPSERT"]}});
    const verified=await evo("webhook/find");
    check(verified?.enabled && verified.url===hook && verified.headers?.["x-core-hook"]===auth,"Não foi possível confirmar o webhook autenticado.");
    await update(org,{enabled:true,starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString(),message:b.message.trim()});
    return reply({ok:true});
  } catch(e){
    if(e instanceof Problem) return reply({error:e.message});
    return reply({error:"Falha ao consultar o serviço. Tente novamente."},500);
  }
});
