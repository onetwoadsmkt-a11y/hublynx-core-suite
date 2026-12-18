import { TemplatePicker } from "./WhatsAppTools";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Trash2, MessageCirclePlus, MessagesSquare, Search, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { openLeadCard } from "@/components/pipeline/LeadCardHost";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Api=(org:string,action:string,fields?:Record<string,unknown>)=>Promise<any>;
type Person={phone:string;contact?:string};
type Thread=Person & {preview:string;outgoing:boolean;sent_at:string};
type Message={id:number;outgoing:boolean;body:string;sent_at:string};
type Lead={id:string;name:string;phone:string|null};
type Props={org:string;api:Api;connected:boolean};
const stamp=(iso:string)=>new Date(iso).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
function useDelayed(value:string){
  const [result,set]=useState(value);
  useEffect(()=>{const id=setTimeout(()=>set(value.trim()),350);return ()=>clearTimeout(id);},[value]);
  return result;
}
export function Inbox(props:Props){
  const {org,api,connected}=props;
  const [peer,select]=useState<Person|null>(null);
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const [creating,setCreating]=useState(false);
  const [number,setNumber]=useState("");
  const search=useDelayed(query);
  const threads=useQuery<{items:Thread[];more:boolean}>({queryKey:["wa-list",org,search,page],
    queryFn:()=>api(org,"inbox",{search,offset:page*50}),gcTime:0,retry:false,refetchInterval:12000});
  function start(){
    const phone=number.replace(/\D/g,"");
    if(!/^\d{8,15}$/.test(phone)) return toast.error("Informe o código do país, DDD e telefone.");
    select({phone});setNumber("");setCreating(false);
  }
  return <div className="grid h-[calc(100dvh-15rem)] min-h-[425px] overflow-hidden rounded-xl border bg-card md:grid-cols-[minmax(260px,32%)_1fr]">
    <aside className={(peer?"hidden md:flex":"flex")+" min-h-0 flex-col border-r"}>
      <div className="space-y-3 border-b p-4">
        <div className="flex items-center justify-between"><b>Conversas</b>
          <Button size="sm" variant="outline" onClick={()=>setCreating(!creating)}><MessageCirclePlus className="mr-2 size-4"/>Nova</Button>
        </div>
        {creating && <form className="flex gap-1" onSubmit={e=>{e.preventDefault();start();}}>
          <Input autoFocus type="tel" aria-label="Número com DDI e DDD" placeholder="+55 12 99999-9999" value={number} onChange={e=>setNumber(e.target.value)}/><Button type="submit">Abrir</Button>
        </form>}
        <div className="relative"><Search className="absolute left-3 top-3 size-4 text-muted-foreground"/><Input className="pl-9" placeholder="Buscar nome ou telefone" aria-label="Buscar conversa" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {threads.isPending?<p className="p-5 text-sm">Carregando conversas…</p>:threads.error?<Button variant="ghost" onClick={()=>void threads.refetch()}>Tentar carregar novamente</Button>:!threads.data.items.length?<p className="p-5 text-sm text-muted-foreground">{search?"Nenhuma conversa encontrada.":"As novas mensagens individuais aparecerão aqui. Use Nova para iniciar uma conversa."}</p>:threads.data.items.map(t=>
          <button key={t.phone} onClick={()=>select(t)} className={"flex w-full items-center gap-3 border-b px-3 py-4 text-left transition-colors hover:bg-muted "+(peer?.phone===t.phone?"bg-primary/10":"")}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold">{t.contact?.slice(0,2).toUpperCase()||<UserRound className="size-4"/>}</span>
            <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-1"><strong className="truncate text-sm">{t.contact||"+"+t.phone}</strong><small className="shrink-0 text-[10px] text-muted-foreground">{stamp(t.sent_at)}</small></span>
            <span className="block truncate text-xs text-muted-foreground">{t.outgoing?"Você · ":""}{t.preview}</span></span>
          </button>)}
      </div>
      {(page>0||threads.data?.more)&&<div className="flex justify-between p-2"><Button variant="ghost" disabled={!page} onClick={()=>setPage(page-1)}>Anterior</Button><Button variant="ghost" disabled={!threads.data?.more} onClick={()=>setPage(page+1)}>Próxima</Button></div>}
      <div className="border-t p-3 text-xs text-muted-foreground">{connected?"● WhatsApp conectado":"○ Sem conexão confirmada"}</div>
    </aside>
    {peer?<Conversation {...props} key={peer.phone} peer={peer} back={()=>select(null)}/>:<div className="hidden place-content-center justify-items-center gap-3 bg-muted/30 p-6 text-center md:grid">
      <MessagesSquare className="size-10 text-muted-foreground"/><h2 className="text-lg font-semibold">Selecione uma conversa</h2>
      <p className="max-w-sm text-sm text-muted-foreground">O histórico começa com a ativação do atendimento no Core. Para falar com um novo contato, clique em Nova.</p>
    </div>}
  </div>;
}
export function Conversation({org,api,connected,peer,back,lead}:Props & {peer:Person;back:()=>void;lead?:Lead & {city?:string;company?:string}}){
  const {phone}=peer;
  const access=useOrgAccess();
  const crm=!lead && access.hasModule("crm");
  const [preview,setPreview]=useState<{through:number;count:number}|null>(null);
  const [seconds,setSeconds]=useState(6);
  const [notice,setNotice]=useState("");
  const [clearing,setClearing]=useState(false);
  const qc=useQueryClient();
  const [draft,setDraft]=useState("");
  const [sending,setSending]=useState(false);
  const [limit,setLimit]=useState(50);
  const [show,setShow]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const stick=useRef(true);
  const history=useQuery<{items:Message[];more:boolean}>({queryKey:["wa-history",org,phone,limit],queryFn:()=>api(org,"history",{phone,limit}),refetchInterval:5000,gcTime:0,retry:false});
  const latest=history.data?.items.at(-1)?.id;
  useEffect(()=>{if(list.current && stick.current) list.current.scrollTop=list.current.scrollHeight;},[latest]);
  async function requestClear(){
    if(preview || clearing || sending) return;
    setNotice("");
    setClearing(true);
    try{
      const snapshot=await api(org,"clearPreview",{phone});
      if(!snapshot.through || !snapshot.count) throw new Error("Histórico indisponível.");
      setSeconds(6);
      setPreview(snapshot);
    }catch(e){setNotice(e instanceof Error?e.message:"Não foi possível consultar o histórico.");}
    finally{setClearing(false);}
  }
  async function clearHistory(){
    if(!preview || clearing) return;
    setClearing(true);
    try{
      const result=await api(org,"clearHistory",{phone,through:preview.through,confirm:true});
      if(!result.ok) throw new Error("A limpeza não foi confirmada.");
      const historyKey=["wa-history",org,phone];
      const inboxKey=["wa-list",org];
      await Promise.all([qc.cancelQueries({queryKey:historyKey}),qc.cancelQueries({queryKey:inboxKey})]);
      qc.setQueriesData<{items:Message[];more:boolean}>({queryKey:historyKey},old=>old&&({...old,items:old.items.filter(m=>m.id>preview.through),more:false}));
      qc.setQueriesData<{items:Thread[];more:boolean}>({queryKey:inboxKey},old=>old&&({...old,items:old.items.filter(t=>t.phone!==phone)}));
      setLimit(50);
      setShow(false);
      setNotice("Histórico limpo no Core.");
      void qc.invalidateQueries({queryKey:historyKey});
      void qc.invalidateQueries({queryKey:inboxKey});
    }catch(e){setNotice(e instanceof Error?e.message:"Não foi possível limpar o histórico.");}
    finally{setClearing(false);setPreview(null);}
  }
  useEffect(()=>{
    if(!preview || clearing) return;
    const timer=window.setTimeout(()=>{
      if(seconds>1) setSeconds(seconds-1);
      else void clearHistory();
    },1000);
    return ()=>window.clearTimeout(timer);
  },[preview,clearing,seconds]);
  useEffect(()=>{
    if(!notice) return;
    const timer=window.setTimeout(()=>setNotice(""),4500);
    return ()=>window.clearTimeout(timer);
  },[notice]);
  async function insertTemplate(body:string){
    let contact=lead;
    if(!contact && access.hasModule("crm")){
      try{contact=(await api(org,"linked",{phone})).lead;}catch{/* Use the WhatsApp name only. */}
    }
    const name=contact?.name||peer.contact||"";
    const values:Record<string,string>={nome:name,primeiro_nome:name.trim().split(/\s+/)[0],telefone:phone,cidade:contact?.city||"",empresa:contact?.company||""};
    const text=body.replace(/\{\s*([a-z_]+)\s*\}/gi,(label,key)=>Object.hasOwn(values,key)&&values[key]?values[key]:label);
    setDraft(prev=>(prev?prev+"\n":"")+text);
    if(/\{[a-z_]+\}/i.test(text))toast.info("Complete os campos entre chaves antes de enviar.");
  }
  async function send(){
    if(!connected || sending || !draft.trim()) return;
    if(/\{\s*(primeiro_nome|nome|empresa|cidade|telefone)\s*\}/i.test(draft)) return toast.error("Preencha os campos do modelo antes de enviar.");
    if(draft.length>4096) return toast.error("Reduza a mensagem para até 4.096 caracteres.");
    setSending(true);
    try{
      const result=await api(org,"send",{phone,text:draft.trim(),leadId:lead?.id});
      if(!result.ok) throw new Error("Envio não confirmado. Verifique a conexão.");
      if(result.warning) toast.warning(result.warning);
      setDraft("");stick.current=true;
      await Promise.all([qc.invalidateQueries({queryKey:["wa-history",org,phone]}),qc.invalidateQueries({queryKey:["wa-list",org]})]);
    }catch(e){toast.error(e instanceof Error?e.message:"Confira o envio no WhatsApp.");}
    finally{setSending(false);}
  }
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-card text-card-foreground">
    <header className="flex items-center gap-2 border-b p-3">
      {!lead&&<Button variant="ghost" size="icon" className="md:hidden" aria-label="Voltar" onClick={back}><ArrowLeft className="size-4"/></Button>}
      <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold">{peer.contact||"+"+phone}</h2>{peer.contact&&<p className="text-xs text-muted-foreground">+{phone}</p>}</div>
      {crm&&<Button variant="outline" size="sm" onClick={()=>setShow(!show)}><UserRound className="mr-1 size-4"/>Lead</Button>}
      {!lead&&access.role==="org_admin"&&<Button variant="ghost" size="sm" className="shrink-0 gap-1.5 px-2 text-destructive hover:text-destructive" disabled={!!preview||clearing||sending||!history.data?.items.length} title="Limpar histórico" aria-label="Limpar histórico" onClick={requestClear}>
        <Trash2 className="size-4"/><span className="hidden lg:inline">Limpar histórico</span>
      </Button>}
    </header>
    {preview && <div className="flex items-center justify-between gap-2 border-b bg-muted px-3 py-2 text-sm">
      <span role="status">{clearing?"Limpando histórico…":`Exclusão para toda a equipe em ${seconds}s · ${preview.count} ${preview.count===1?"mensagem":"mensagens"}`}</span>
      {!clearing&&<Button size="sm" variant="outline" onClick={()=>setPreview(null)}>Desfazer</Button>}
    </div>}
    {notice && <p role="status" className="border-b px-3 py-2 text-sm">{notice}</p>}
    {crm&&show&&<LeadPanel org={org} api={api} phone={phone}/>}
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/35 p-4" ref={list} onScroll={e=>{const el=e.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
      {history.error&&<p role="alert" className="text-sm">Não foi possível atualizar o histórico.</p>}
      {history.isPending?<p className="text-sm">Carregando…</p>:!preview&&history.data?.more&&<Button variant="outline" size="sm" disabled={limit>=500} onClick={()=>setLimit(limit+50)}>{limit>=500?"Exibindo as últimas 500":"Mensagens anteriores"}</Button>}
      {history.data?.items.length===0&&<p className="text-center text-sm text-muted-foreground">Nenhuma mensagem registrada no Core para este número.</p>}
      {history.data?.items.filter(m=>!preview||m.id>preview.through).map(m=><div key={m.id} className={"w-fit max-w-[85%] rounded-2xl px-3 py-2 shadow-sm "+(m.outgoing?"ml-auto rounded-br-sm bg-primary text-primary-foreground":"rounded-bl-sm border bg-card")}>
        <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{m.body}</p>
        <time className="mt-1 block text-right text-[10px] opacity-75" dateTime={m.sent_at}>{stamp(m.sent_at)}</time>
      </div>)}
    </div>
    <div className="border-t px-3 pt-2"><TemplatePicker org={org} disabled={sending} onPick={insertTemplate}/></div>
    <div className="flex items-end gap-2 p-3">
      <Textarea className="max-h-32 min-h-11 resize-none" rows={2} maxLength={4096} value={draft} disabled={sending||!connected} placeholder={connected?"Escreva uma mensagem":"Conecte o aparelho em Configurações"} aria-label="Mensagem" onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing&&window.matchMedia("(pointer:fine)").matches){e.preventDefault();void send();}}}/>
      <Button size="icon" disabled={!connected||sending||!draft.trim()} aria-label="Enviar mensagem" onClick={send}><Send className="size-4"/></Button>
    </div>
  </section>;
}
function LeadPanel({org,api,phone}:{org:string;api:Api;phone:string}){
  const [search,setSearch]=useState("");
  const term=useDelayed(search);
  const linked=useQuery<{lead:Lead|null}>({queryKey:["wa-lead",org,phone],queryFn:()=>api(org,"linked",{phone}),gcTime:0,retry:false});
  const found=useQuery<{items:Lead[]}>({queryKey:["wa-options",org,term],queryFn:()=>api(org,"leads",{phone,term}),enabled:term.length>1,gcTime:0,retry:false});
  async function link(lead:string|null){
    try{await api(org,"link",{phone,lead});setSearch("");await linked.refetch();}
    catch{toast.error("Não foi possível atualizar o vínculo.");}
  }
  const lead=linked.data?.lead;
  return <div className="max-h-48 space-y-2 overflow-auto border-b p-3 text-sm">
    {linked.error||found.error?<p>Confira a permissão de CRM.</p>:linked.isPending?"Consultando CRM…":lead?<div className="flex items-center justify-between gap-2"><button className="truncate font-semibold underline" onClick={()=>openLeadCard(lead.id)}>Abrir · {lead.name}</button><Button size="sm" variant="ghost" onClick={()=>link(null)}>Desvincular</Button></div>:<>
      <Input placeholder="Vincular lead por nome ou telefone" aria-label="Pesquisar lead" value={search} onChange={e=>setSearch(e.target.value)}/>
      {found.data?.items.length===0&&<p>Nenhum lead encontrado.</p>}
      {found.data?.items.map(l=><button className="block w-full rounded p-2 text-left hover:bg-muted" key={l.id} onClick={()=>link(l.id)}>{l.name} · {l.phone}</button>)}
    </>}
  </div>;
}
