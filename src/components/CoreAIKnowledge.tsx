import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Target, FileText, ClipboardList, Megaphone, Users, Settings } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { supabase } from "@/integrations/supabase/client";
const sections = [{id:"icp",name:"ICP",icon:Target},{id:"documents",name:"Documentos",icon:FileText},{id:"forms",name:"Formulários",icon:ClipboardList},{id:"campaigns",name:"Campanhas",icon:Megaphone},{id:"commercial",name:"Comercial",icon:Users},{id:"instructions",name:"Configuração da IA",icon:Settings}];
type Entry={id:string;category:string;title:string;content:string};
export function CoreAIKnowledge(){
 const {activeOrganizationId:org,activeOrganization,role}=useWorkspace();
 const admin=role==="org_admin"||role==="super_admin";
 const qc=useQueryClient(); const [tab,setTab]=useState("overview");
 const [draft,setDraft]=useState({id:"",title:"",content:""});
 const [error,setError]=useState("");
 const key=["core-ai-knowledge",org];
 const query=useQuery({queryKey:key,enabled:!!org,queryFn:async()=>{const {data,error}=await (supabase as any).from("core_ai_knowledge").select("id,category,title,content").eq("organization_id",org).order("created_at",{ascending:false});if(error)throw error;return data as Entry[];}});
 const rows=query.data??[];
 const save=useMutation({mutationFn:async()=>{if(!org||!admin||!draft.title.trim()||!draft.content.trim())throw new Error("Preencha título e conteúdo.");const table=(supabase as any).from("core_ai_knowledge");const payload={title:draft.title.trim(),content:draft.content.trim()};const {error}=await (draft.id?table.update(payload).eq("id",draft.id).eq("organization_id",org).select().single():table.insert({...payload,organization_id:org,category:tab}).select().single());if(error)throw error;},onSuccess:()=>{setDraft({id:"",title:"",content:""});setError("");void qc.invalidateQueries({queryKey:key});},onError:(e:any)=>setError(e.message??"Erro ao salvar")});
 if(!org)return null;
 return <main className="mx-auto w-full max-w-7xl space-y-6 p-6">
 <div><div className="text-sm text-muted-foreground">Core AI / Base de conhecimento</div><h1 className="text-3xl font-bold tracking-tight">Base de Conhecimento</h1><p className="text-muted-foreground">{activeOrganization?.name} · Inteligência comercial</p></div>
 <div className="rounded-2xl bg-[#071A3D] p-7 text-white"><Sparkles className="mb-3 text-[#00D084]"/><h2 className="text-2xl font-bold">Conecte aquisição, qualificação e conversão.</h2><p className="mt-2 text-sm text-slate-200">Centralize o ICP, formulários, campanhas e conhecimento comercial.</p></div>
 <div className="flex flex-wrap gap-2 border-b pb-3">{[{id:"overview",name:"Visão geral"},...sections].map(s=><button key={s.id} onClick={()=>{setTab(s.id);setDraft({id:"",title:"",content:""});setError("");}} className={"rounded-lg px-4 py-2 text-sm font-medium "+(tab===s.id?"bg-[#071A3D] text-white":"bg-muted")}>{s.name}</button>)}</div>
 {query.isError&&<p role="alert" className="text-destructive">Não foi possível carregar a base.</p>}
 {query.isLoading?<p>Carregando...</p>:tab==="overview"?<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{sections.map(s=><button key={s.id} onClick={()=>setTab(s.id)} className="rounded-xl border bg-card p-5 text-left shadow-sm"><s.icon className="mb-4 text-[#00A875]"/><h3 className="font-semibold">{s.name}</h3><div className="mt-2 text-3xl font-bold">{rows.filter(r=>r.category===s.id).length}</div><p className="text-sm text-muted-foreground">Registros cadastrados</p></button>)}</div>:<div className="grid gap-5 lg:grid-cols-2"><section className="space-y-3">{rows.filter(r=>r.category===tab).map(r=><article key={r.id} className="rounded-xl border bg-card p-4"><h3 className="font-semibold">{r.title}</h3><p className="mt-2 whitespace-pre-wrap text-sm">{r.content}</p>{admin&&<button className="mt-3 text-sm font-medium text-primary" onClick={()=>setDraft(r)}>Editar</button>}</article>)}{!rows.some(r=>r.category===tab)&&<p className="text-muted-foreground">Nenhum registro cadastrado.</p>}</section>{admin&&<form className="space-y-3 rounded-xl border bg-card p-5" onSubmit={e=>{e.preventDefault();save.mutate();}}><h3 className="font-semibold">{draft.id?"Editar registro":"Novo registro"}</h3><label className="block text-sm">Título<input required maxLength={200} className="mt-1 w-full rounded-md border bg-background p-2" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label><label className="block text-sm">Conteúdo<textarea required maxLength={20000} rows={10} className="mt-1 w-full rounded-md border bg-background p-2" value={draft.content} onChange={e=>setDraft({...draft,content:e.target.value})}/></label>{error&&<p role="alert" className="text-destructive">{error}</p>}<button disabled={save.isPending} className="rounded-lg bg-[#071A3D] px-5 py-2 text-white">{save.isPending?"Salvando...":"Salvar"}</button></form>}</div>}
 </main>;
}
