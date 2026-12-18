import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";

export async function api(org:string,action:string,fields:Record<string,unknown>={}) {
  const {data,error}=await supabase.functions.invoke("core-whatsapp",{body:{org,action,...fields}});
  if(error || !data) throw new Error("Não foi possível acessar o serviço de WhatsApp. Tente novamente.");
  if(data.error) throw new Error(data.error);
  return data;
}

export function Notice({org,reload}:{org:string;reload:()=>Promise<unknown>}){
  const [busy,setBusy]=useState(false);
  const qc=useQueryClient();
  async function accept(){
    setBusy(true);
    try {
      const result=await api(org,"acknowledge",{accept:true});
      if(!result.ok) throw new Error("Não foi possível confirmar a ciência.");
      await qc.invalidateQueries({queryKey:["core-wa",org,false]});
      await reload();
    }catch(e){toast.error(e instanceof Error?e.message:"Erro ao confirmar ciência.");}
    finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm text-foreground" aria-labelledby="wa-warning">
    <h2 className="flex items-center gap-2 text-base font-semibold" id="wa-warning"><ShieldAlert className="size-5 shrink-0 text-amber-600"/>Esta conexão usa uma API não oficial do WhatsApp</h2>
    <p>O Core conecta o aparelho pela Evolution API com Baileys. A sessão pode cair e o WhatsApp pode restringir ou bloquear o número.</p>
    <ul className="list-disc space-y-1 pl-5">
      <li>Envie mensagens apenas a contatos que autorizaram a comunicação. Respeite pedidos para interromper o contato.</li>
      <li>Confira o destinatário e o texto antes de enviar. Revise as automações para evitar mensagens repetidas.</li>
      <li>Não faça disparos em massa. O Kanban bloqueia envios em lote e retroativos.</li>
    </ul>
    <Button type="button" className="h-auto whitespace-normal" disabled={busy} onClick={accept}>{busy?"Registrando…":"Li e estou ciente do uso da API não oficial"}</Button>
  </section>;
}
type Template={id:string;title:string;body:string};
function useTemplates(org:string){
  return useQuery<Template[]>({queryKey:["wa-templates",org],queryFn:async()=> (await api(org,"templates")).items??[],enabled:!!org,retry:false,staleTime:30000,gcTime:0});
}
export function TemplatePicker({org,onPick,disabled=false}:{org:string;onPick:(text:string)=>void;disabled?:boolean}){
  const q=useTemplates(org);
  return <select aria-label="Inserir modelo de WhatsApp" className="h-8 w-full min-w-0 rounded-md border bg-background px-2 text-xs text-foreground" value="" disabled={disabled||!q.data?.length} onChange={e=>{
    const chosen=q.data?.find(t=>t.id===e.target.value);
    if(chosen)onPick(chosen.body);
  }}>
    <option value="">{q.error?"Modelos indisponíveis":q.isPending?"Carregando modelos…":q.data?.length?"Inserir modelo de WhatsApp":"Crie um modelo em Atendimento → Modelos"}</option>
    {q.data?.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}
  </select>;
}
export function KanbanPicker({onPick}:{onPick:(text:string)=>void}){
  const access=useOrgAccess();
  return access.activeOrg && access.hasModule("atendimento")?<TemplatePicker org={access.activeOrg.id} onPick={onPick}/>:null;
}
const empty={id:"",title:"",body:""};
export function Models({org}:{org:string}){
  const admin=useOrgAccess().role==="org_admin";
  const q=useTemplates(org);
  const [edit,setEdit]=useState<Template|null>(null);
  const [busy,setBusy]=useState(false);
  const qc=useQueryClient();
  async function save(t:Template,remove=false){
    if(remove && !window.confirm("Excluir o modelo “"+t.title+"”? Mensagens e regras já salvas serão mantidas."))return;
    setBusy(true);
    try{
      await api(org,remove?"deleteTemplate":"saveTemplate",t);
      await qc.invalidateQueries({queryKey:["wa-templates",org]});
      setEdit(null);
      toast.success(remove?"Modelo excluído.":"Modelo salvo.");
    }catch(e){toast.error(e instanceof Error?e.message:"Falha ao atualizar modelo.");}
    finally{setBusy(false);}
  }
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Modelos de WhatsApp</h2>
      <p className="text-sm text-muted-foreground">Mensagens da equipe para usar no chat e nas automações individuais do Kanban.</p></div>
      {admin&&!edit&&<Button onClick={()=>setEdit(empty)}><Plus className="mr-2 size-4"/>Novo modelo</Button>}
    </header>
    {edit&&<div className="space-y-3 rounded-xl border bg-card p-4">
      <label className="block text-sm">Título<Input maxLength={80} value={edit.title} placeholder="Ex. Confirmar reunião" onChange={e=>setEdit({...edit,title:e.target.value})}/></label>
      <label className="block text-sm">Mensagem<Textarea rows={4} maxLength={4096} value={edit.body} onChange={e=>setEdit({...edit,body:e.target.value})}/></label>
      <div className="flex flex-wrap gap-2">{["primeiro_nome","nome","empresa","cidade","telefone"].map(v=><button type="button" key={v} className="rounded-md border px-2 py-1 text-xs" onClick={()=>setEdit({...edit,body:(edit.body+"{"+v+"}").slice(0,4096)})}>{"{"+v+"}"}</button>)}</div>
      <p className="text-xs text-muted-foreground">Alterar um modelo não modifica as automações já salvas. Confira os campos personalizados antes do envio.</p>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={()=>setEdit(null)} disabled={busy}>Cancelar</Button><Button onClick={()=>save(edit)} disabled={busy||!edit.title.trim()||!edit.body.trim()}>Salvar modelo</Button></div>
    </div>}
    {q.error?<p role="alert">Não foi possível carregar os modelos.</p>:q.isPending?<p>Carregando…</p>:!q.data.length?<p>Nenhum modelo cadastrado.</p>:<div className="grid gap-3 md:grid-cols-2">{q.data.map(t=><article key={t.id} className="space-y-2 rounded-xl border bg-card p-4">
      <div className="flex items-center gap-1"><h3 className="min-w-0 flex-1 break-words font-semibold">{t.title}</h3>
      {admin&&!edit&&<><Button variant="ghost" size="icon" disabled={busy} onClick={()=>setEdit(t)} aria-label={"Editar "+t.title}><Pencil className="size-4"/></Button><Button variant="ghost" size="icon" disabled={busy} onClick={()=>save(t,true)} aria-label={"Excluir "+t.title}><Trash2 className="size-4"/></Button></>}</div>
      <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{t.body}</p>
    </article>)}</div>}
  </div>;
}
