import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Sparkles, Trash2, MessageCirclePlus, MessagesSquare, Search, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { openLeadCard } from "@/components/pipeline/LeadCardHost";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";

import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";

function HistoryLaunch({org}:{org:string}){
  const [key,setKey]=useState("");
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    let alive=true;
    void supabase.auth.getSession().then(({data})=>{
      const user=data.session?.user.id;
      if(!alive || !user) return;
      const storageKey="core:wa:clear-history:v1:"+org+":"+user;
      setKey(storageKey);
      try{setOpen(localStorage.getItem(storageKey)!=="seen");}catch{setOpen(true);}
    });
    return ()=>{alive=false;};
  },[org]);
  function dismiss(){
    setOpen(false);
    try{if(key)localStorage.setItem(key,"seen");}catch{ /* Armazenamento local indisponível. */ }
  }
  return <>
    <button type="button" onClick={()=>setOpen(true)} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary" aria-label="Novidade do Atendimento"><Sparkles className="size-3.5"/>Novo</button>
    <Dialog open={open} onOpenChange={next=>next?setOpen(true):dismiss()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md gap-5 overflow-hidden rounded-2xl p-6">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary"><Sparkles className="size-4"/>Novo no Atendimento</div>
        <div className="space-y-2">
          <DialogTitle className="text-2xl font-semibold tracking-tight">Limpe o histórico de uma conversa</DialogTitle>
          <DialogDescription>Abra uma conversa e toque na lixeira ao lado de Lead. Antes de confirmar, confira o número e o total de mensagens.</DialogDescription>
        </div>
        <div aria-hidden="true" className="flex items-center gap-2 rounded-xl border bg-muted/40 p-3 text-xs">
          <span className="grid size-8 place-items-center rounded-full bg-background"><UserRound className="size-4"/></span>
          <span className="flex-1 font-medium">Contato</span>
          <span className="rounded-md border bg-background px-2 py-1">Lead</span>
          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-1.5 text-destructive"><Trash2 className="size-4"/>Limpar histórico</span>
        </div>
        <p className="text-sm leading-relaxed"><strong>A exclusão é definitiva para toda a equipe no Core.</strong> As mensagens no celular, o cadastro do lead e as automações ficam preservados.</p>
        <Button onClick={dismiss}>Ir para conversas</Button>
      </DialogContent>
    </Dialog>
  </>;
}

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
  const admin=useOrgAccess().role==="org_admin";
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
        <div className="flex items-center justify-between"><div className="flex flex-wrap items-center gap-1.5"><b>Conversas</b>{admin&&<HistoryLaunch org={org}/>}</div>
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
function Conversation({org,api,connected,peer,back}:Props & {peer:Person;back:()=>void}){
  const {phone}=peer;
  const access=useOrgAccess();
  const crm=access.hasModule("crm");
  const [preview,setPreview]=useState<{through:number;count:number}|null>(null);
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
    setClearing(true);
    try{
      const snapshot=await api(org,"clearPreview",{phone});
      if(!snapshot.through || !snapshot.count) throw new Error("Histórico indisponível.");
      setPreview(snapshot);
    }catch(e){toast.error(e instanceof Error?e.message:"Não foi possível consultar o histórico.");}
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
      toast.success("Histórico limpo no Core.");
      void qc.invalidateQueries({queryKey:historyKey});
      void qc.invalidateQueries({queryKey:inboxKey});
    }catch(e){toast.error(e instanceof Error?e.message:"Não foi possível limpar o histórico.");}
    finally{setClearing(false);setPreview(null);}
  }
  async function send(){
    if(!connected || sending || !draft.trim()) return;
    setSending(true);
    try{
      await api(org,"send",{phone,text:draft.trim()});
      setDraft("");stick.current=true;
      await Promise.all([qc.invalidateQueries({queryKey:["wa-history",org,phone]}),qc.invalidateQueries({queryKey:["wa-list",org]})]);
    }catch(e){toast.error(e instanceof Error?e.message:"Confira o envio no WhatsApp.");}
    finally{setSending(false);}
  }
  return <section className="flex min-h-0 min-w-0 flex-col">
    <header className="flex items-center gap-2 border-b p-3">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Voltar" onClick={back}><ArrowLeft className="size-4"/></Button>
      <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold">{peer.contact||"+"+phone}</h2>{peer.contact&&<p className="text-xs text-muted-foreground">+{phone}</p>}</div>
      {crm&&<Button variant="outline" size="sm" onClick={()=>setShow(!show)}><UserRound className="mr-1 size-4"/>Lead</Button>}
      {access.role==="org_admin"&&<Button variant="ghost" size="sm" className="shrink-0 gap-1.5 px-2 text-destructive hover:text-destructive" disabled={clearing||sending||!history.data?.items.length} title="Limpar histórico" aria-label="Limpar histórico" onClick={requestClear}>
        <Trash2 className="size-4"/><span className="hidden lg:inline">Limpar histórico</span>
      </Button>}
    </header>
    <AlertDialog open={!!preview} onOpenChange={open=>{if(!open&&!clearing)setPreview(null);}}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Limpar histórico desta conversa?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              <p className="break-words font-semibold text-foreground">{peer.contact} +{phone}</p>
              <p>Você vai excluir {preview?.count} {preview?.count===1?"mensagem":"mensagens"} do Core para toda a equipe, incluindo as que ficaram fora da tela. Esta ação é irreversível.</p>
              <p>O WhatsApp do celular, o cadastro do lead e as automações serão preservados. Mensagens novas continuarão chegando.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={clearing}>Cancelar</AlertDialogCancel>
          <Button variant="destructive" disabled={clearing} onClick={clearHistory}>{clearing?"Limpando…":"Confirmar exclusão"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {crm&&show&&<LeadPanel org={org} api={api} phone={phone}/>}
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/35 p-4" ref={list} onScroll={e=>{const el=e.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
      {history.error&&<p role="alert" className="text-sm">Não foi possível atualizar o histórico.</p>}
      {history.isPending?<p className="text-sm">Carregando…</p>:history.data?.more&&<Button variant="outline" size="sm" disabled={limit>=500} onClick={()=>setLimit(limit+50)}>{limit>=500?"Exibindo as últimas 500":"Mensagens anteriores"}</Button>}
      {history.data?.items.length===0&&<p className="text-center text-sm text-muted-foreground">Nenhuma mensagem registrada no Core para este número.</p>}
      {history.data?.items.map(m=><div key={m.id} className={"w-fit max-w-[85%] rounded-2xl px-3 py-2 shadow-sm "+(m.outgoing?"ml-auto rounded-br-sm bg-primary text-primary-foreground":"rounded-bl-sm border bg-card")}>
        <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{m.body}</p>
        <time className="mt-1 block text-right text-[10px] opacity-75" dateTime={m.sent_at}>{stamp(m.sent_at)}</time>
      </div>)}
    </div>
    <div className="flex items-end gap-2 border-t p-3">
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
