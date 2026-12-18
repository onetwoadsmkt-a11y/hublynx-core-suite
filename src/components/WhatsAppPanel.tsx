import { Inbox } from "@/components/WhatsAppInbox";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { QrCode, RefreshCw, Smartphone, CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

async function api(org:string,action:string,fields:Record<string,unknown>={}) {
  const {data,error}=await supabase.functions.invoke("core-whatsapp",{body:{org,action,...fields}});
  if(error || !data) throw new Error("Não foi possível acessar o serviço de WhatsApp. Tente novamente.");
  if(data.error) throw new Error(data.error);
  return data;
}
const errorText=(e:unknown)=>e instanceof Error?e.message:"Não foi possível concluir.";
function localTime(value:string|null){
  return value?new Date(Date.parse(value)-10800000).toISOString().slice(0,16):"";
}
const standard="Olá! Obrigado por entrar em contato com a ValeSafe Expansão. Estamos em férias coletivas e responderemos assim que retomarmos o atendimento. Para adiantar, pode nos dizer seu nome e a cidade onde pretende abrir a franquia? Boas festas!";
function useSettings(org:string,admin=false){
  return useQuery({queryKey:["core-wa",org,admin],queryFn:()=>api(org,admin?"admin":"load"),retry:false,refetchOnWindowFocus:false,gcTime:0});
}
export function WhatsAppAdmin({org}:{org:string}){
  const cfg=useSettings(org,true);
  const [token,setToken]=useState("");
  const [busy,setBusy]=useState(false);
  if(cfg.error) return <p role="alert">{errorText(cfg.error)}</p>;
  if(!cfg.data?.available) return null;
  async function link(){
    if(cfg.data.configured && !confirm("Substituir o token e pausar o aviso de férias?")) return;
    setBusy(true);
    try {
      await api(org,"setup",{token:token.trim()});
      setToken("");
      await cfg.refetch();
      toast.success("Vínculo validado. Conecte o aparelho em Atendimento.");
    } catch(e){toast.error(errorText(e));} finally{setBusy(false);}
  }
  return <Card className="space-y-3 p-5">
    <h3 className="font-semibold">WhatsApp · {cfg.data.instance}</h3>
    <p className="text-sm text-muted-foreground">{cfg.data.configured?"Token validado. Preencha apenas para substituir.":"Vincule a instância para liberar o pareamento em Atendimento."} Copie o token do cartão da instância no Evolution Manager. Mantenha a chave global fora deste campo.</p>
    <div className="flex flex-wrap gap-2">
      <Input className="min-w-48 flex-1" type="password" autoComplete="new-password" aria-label="Token da instância" placeholder="Token da instância" value={token} onChange={e=>setToken(e.target.value)}/>
      <Button type="button" disabled={!token.trim()||busy} onClick={link}>{busy?"Validando…":"Validar e vincular"}</Button>
    </div>
  </Card>;
}

export function WhatsAppPage(){
  const {activeOrg,hasModule,isLoading}=useOrgAccess();
  if(isLoading) return <p>Carregando atendimento…</p>;
  if(!activeOrg || activeOrg.support || activeOrg.readOnly || !hasModule("atendimento")) return <p>Entre com uma conta da empresa com permissão de Atendimento para gerenciar o WhatsApp.</p>;
  return <section className="mx-auto max-w-7xl space-y-5">
    <div><p className="text-sm text-muted-foreground">{activeOrg.name} / Atendimento</p>
    <h1 className="text-2xl font-semibold tracking-tight">WhatsApp</h1></div>
    <Workspace key={activeOrg.id} org={activeOrg.id}/>
  </section>;
}
function Workspace({org}:{org:string}){
  const cfg=useSettings(org);
  if(cfg.isPending) return <p>Carregando WhatsApp…</p>;
  if(cfg.error) return <p role="alert">{errorText(cfg.error)}</p>;
  if(!cfg.data.available) return <Card className="p-5">WhatsApp ainda não habilitado para esta empresa.</Card>;
  if(!cfg.data.configured) return <Card className="p-5">Aguardando vínculo da instância {cfg.data.instance} pela administração da Hublynx.</Card>;
  return <Controls org={org} config={cfg.data} reload={async()=>{await cfg.refetch();}}/>;
}
type Settings={instance:string;enabled:boolean;starts_at:string|null;ends_at:string|null;message:string;last_sent:string|null;last_error:string|null};
function Controls({org,config,reload}:{org:string;config:Settings;reload:()=>Promise<void>}){
  const [tab,setTab]=useState("Conversas");
  const [start,setStart]=useState(localTime(config.starts_at));
  const [end,setEnd]=useState(localTime(config.ends_at));
  const [message,setMessage]=useState(config.message || standard);
  const [qr,setQr]=useState("");
  const [busy,setBusy]=useState("");
  const [now,setNow]=useState(Date.now);
  const status=useQuery({queryKey:["wa-state",org],queryFn:()=>api(org,"status"),refetchInterval:qr?3000:60000,retry:false,gcTime:0});
  const connected=!status.error && status.data?.state==="open";
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),15000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(!qr) return;
    if(connected){setQr("");return;}
    const timer=setTimeout(()=>{setQr("");toast.info("Gere um novo QR Code se ainda precisar conectar.");},40000);
    return ()=>clearTimeout(timer);
  },[connected,qr]);
  async function run(action:string){
    if(action==="disconnect" && !confirm("Desconectar o WhatsApp e pausar o aviso de férias?")) return;
    setBusy(action);
    try{
      if(action==="pair") setQr((await api(org,action)).qr);
      else {
        if(action==="disconnect") await api(org,action);
        else await api(org,"save",{enabled:action==="activate",start:start+":00-03:00",end:end+":00-03:00",message});
        toast.success(action==="activate"?"Programação salva.":action==="disconnect"?"WhatsApp desconectado.":"Aviso pausado.");
      }
    } catch(e){ toast.error(errorText(e)); }
    finally{setBusy("");void status.refetch();void reload();}
  }
  const scheduled=config.enabled && now<Date.parse(config.ends_at||"");
  const label=!scheduled?"Desativado":now<Date.parse(config.starts_at||"")?"Agendado":connected?"Ativo":"Sem conexão confirmada";
  return <>
    <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Atendimento">
      {["Conversas","Automações","Configurações"].map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{setTab(t);setQr("");}} className={"border-b-2 px-2 py-3 text-sm sm:px-5 "+(t===tab?"border-primary font-semibold":"border-transparent text-muted-foreground")}>{t}</button>)}
    </nav>
    {tab==="Conversas"&&<Inbox org={org} api={api} connected={connected}/>}
    {tab==="Configurações"&&<Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Smartphone className="size-5"/>
        <div className="flex-1"><h2 className="font-semibold">{config.instance}</h2>
          <p aria-live="polite" className={connected?"text-sm text-emerald-600":"text-sm text-muted-foreground"}>{status.error?errorText(status.error):status.isPending?"Consultando…":connected?"Conectado "+(status.data.phone?" · +"+status.data.phone:""):status.data?.state==="connecting"?"Aguardando leitura":"Desconectado"}</p>
        </div>
        <Button variant="outline" size="icon" aria-label="Atualizar conexão" onClick={()=>void status.refetch()}><RefreshCw className="size-4"/></Button>
        {connected?<Button variant="outline" disabled={!!busy} onClick={()=>run("disconnect")}>Desconectar</Button>:
          <Button disabled={!!busy || status.isPending || !!qr} onClick={()=>run("pair")}><QrCode className="mr-2 size-4"/>{busy==="pair"?"Gerando…":"Conectar WhatsApp"}</Button>}
      </div>
      {qr && !connected && <div className="flex flex-wrap items-center gap-5 border-t pt-4">
        <img src={qr} alt="Código de pareamento temporário" className="w-64 max-w-full rounded-lg bg-white p-3"/>
        <div className="min-w-48 flex-1 space-y-2 text-sm"><b>Leia o código com o celular da empresa</b>
          <p>No WhatsApp Business, abra Aparelhos conectados e toque em Conectar aparelho. Mantenha o código em sigilo.</p>
          <Button variant="outline" onClick={()=>setQr("")}>Ocultar código</Button>
        </div>
      </div>}
    </Card>}
    {tab==="Automações"&&<Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center gap-2"><CalendarClock className="size-5"/><h2 className="flex-1 font-semibold">Aviso de férias</h2><span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">{label}</span></div>
      <p className="text-sm text-muted-foreground">Horário de Brasília. O aviso para no instante do retorno. Cada contato recebe até uma resposta a cada 24 horas em conversa individual.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm">Início<Input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label>
        <label className="space-y-2 text-sm">Retorno<Input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)}/></label>
      </div>
      <label className="block space-y-2 text-sm">Mensagem de ausência<Textarea className="min-h-32" value={message} maxLength={1500} onChange={e=>setMessage(e.target.value)}/></label>
      <p className="text-xs text-muted-foreground">Para evitar duplicidade, desative o aviso de ausência do aplicativo quando ativar este. A conexão via Baileys é não oficial e pode sofrer interrupções.</p>
      {config.last_sent && <p className="text-sm">Último envio aceito pela API em {new Date(config.last_sent).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}</p>}
      {config.last_error && <p role="alert">O último envio falhou. Verifique a conexão.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {scheduled && <Button variant="outline" disabled={!!busy} onClick={()=>run("pause")}>Pausar aviso</Button>}
        <Button disabled={!!busy || !connected || !start || !end || !message.trim()} onClick={()=>run("activate")}>{busy==="activate"?"Salvando…":scheduled?"Atualizar programação":"Salvar e ativar"}</Button>
      </div>
    </Card>}
  </>;
}
