import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Clock, ArrowRight, Download, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useBrandPalette } from "@/hooks/useBrandPalette";
import { getLeadJourney } from "@/lib/pipeline/pipeline.functions";
import { toast } from "sonner";

const fmt=(v:string)=>new Date(v).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"});
const duration=(a:string,b:string)=>{const m=Math.max(0,Math.floor((Date.parse(b)-Date.parse(a))/60000));return [Math.floor(m/1440)?Math.floor(m/1440)+"d":"",Math.floor(m%1440/60)?Math.floor(m%1440/60)+"h":"",m%60+"min"].filter(Boolean).join(" ");};
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
export function LeadJourneyButton({leadId,compact=false}:{leadId:string;compact?:boolean}){
  const [open,setOpen]=useState(false);
  const {activeOrganizationId,activeOrganization,brand}=useWorkspace();
  const palette=useBrandPalette();
  const fn=useServerFn(getLeadJourney);
  const q=useQuery({queryKey:["lead-journey",activeOrganizationId,leadId],queryFn:()=>fn({data:{leadId,organizationId:activeOrganizationId!}}),enabled:open&&!!activeOrganizationId,staleTime:0});
  const d=q.data;
  const stage=(id:unknown)=>{if(typeof id!=="string")return "Sem etapa registrada";const s=d?.stages.find(x=>x.id===id);return s?s.name+(d?.pipelines.find(p=>p.id===s.pipeline_id)?" · "+d.pipelines.find(p=>p.id===s.pipeline_id)!.name:""):"Etapa histórica indisponível";};
  const moves=(d?.events??[]).filter(e=>e.kind==="stage_changed");
  const meta=(e:typeof moves[number])=>(e.meta??{}) as {from?:string;to?:string};
  const first=moves[0];
  const items=d?[{id:"created",at:d.lead.created_at,title:"Lead captado",desc:first?stage(meta(first).from):"Etapa inicial não registrada"},...moves.map(e=>({id:e.id,at:e.created_at,title:stage(meta(e).to),desc:"Origem: "+stage(meta(e).from)}))]:[];
  const company=activeOrganization?.name??"Core Suite";
  const print=()=>{
    if(!d)return;
    const w=window.open("","_blank","width=900,height=800");if(!w){toast.error("Permita pop-ups para exportar o PDF.");return;}
    w.opener=null;
    const logo=brand?.logoUrl;
    const safeLogo=logo&&/^https?:\/\//i.test(logo)?'<img src="'+esc(logo)+'" style="max-height:48px;max-width:180px;object-fit:contain" alt="">':"";
    w.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Jornada do lead</title><style>@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#17243a;print-color-adjust:exact;-webkit-print-color-adjust:exact}header{border-bottom:4px solid '+palette.primary+';padding-bottom:16px}h1{font-size:24px;color:'+palette.ink+'}article{break-inside:avoid;border-left:3px solid '+palette.primary+';padding:12px 18px;margin-left:10px}small{color:#52617a}h2{font-size:15px;margin:5px 0}footer{margin-top:24px;color:#52617a}</style></head><body><header>'+safeLogo+'<h1>Jornada do lead</h1><b>'+esc(company)+'</b><p>'+esc(d.lead.name)+'</p><p>Etapa atual: '+esc(stage(d.lead.stage_id))+'</p></header>'+items.map((x,i)=>'<article><small>'+esc(fmt(x.at))+'</small><h2>'+esc(x.title)+'</h2><p>'+esc(x.desc)+'</p>'+(i?'<small>Intervalo desde o registro anterior: '+esc(duration(items[i-1].at,x.at))+'</small>':'')+'</article>').join('')+'<footer>Histórico registrado no CRM · Horário de Brasília · Etapas ausentes não são presumidas.</footer></body></html>');
    w.document.close();
    const ready=Array.from(w.document.images).map(img=>img.complete?Promise.resolve():new Promise<void>(resolve=>{img.onload=()=>resolve();img.onerror=()=>resolve();}));
    void Promise.race([Promise.all(ready),new Promise(resolve=>setTimeout(resolve,2000))]).then(()=>{w.focus();w.print();});
  };
  return <><Button type="button" size="sm" variant="outline" title="Linha do tempo" aria-label="Linha do tempo" onClick={e=>{e.stopPropagation();setOpen(true);}}><Clock className="h-4 w-4"/>{!compact&&<span className="ml-1">Linha do tempo</span>}</Button><Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] w-[95vw] max-w-2xl overflow-y-auto" onClick={e=>e.stopPropagation()}><DialogTitle>Jornada do lead</DialogTitle><DialogDescription>Histórico de movimentações · Horário de Brasília</DialogDescription>{q.isPending?<p>Carregando jornada…</p>:q.isError?<p className="text-destructive">Não foi possível carregar o histórico.</p>:d&&<><div className="rounded-xl p-5 text-white" style={{background:palette.ink}}><p className="text-xs opacity-80">{company}</p><h2 className="text-xl font-bold">{d.lead.name}</h2><p className="mt-2 text-sm">Etapa atual: {stage(d.lead.stage_id)}</p><div className="mt-4 flex gap-6"><div><p className="text-xs opacity-80">Movimentações</p><strong className="text-2xl">{moves.length}</strong></div><div><p className="text-xs opacity-80">Tempo desde a captação</p><strong className="text-2xl">{duration(d.lead.created_at,new Date().toISOString())}</strong></div></div></div><div className="relative ml-4 border-l-2 pl-6" style={{borderColor:palette.primary}}>{items.map((x,i)=><div key={x.id} className="relative pb-5"><span className="absolute -left-[35px] top-2 grid h-5 w-5 place-items-center rounded-full text-white" style={{background:palette.ink}}>{i===0?<CircleCheck className="h-3 w-3"/>:<ArrowRight className="h-3 w-3"/>}</span>{i>0&&<p className="mb-2 text-xs text-muted-foreground">{duration(items[i-1].at,x.at)} desde o registro anterior</p>}<div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{fmt(x.at)}</p><h3 className="font-bold">{x.title}</h3><p className="text-sm text-muted-foreground">{x.desc}</p></div></div>)}</div><p className="text-xs text-muted-foreground">Somente movimentações registradas. Etapas excluídas ou sem histórico podem não ser identificadas.</p><Button onClick={print}><Download className="mr-2 h-4 w-4"/> Exportar PDF</Button></>}</DialogContent></Dialog></>;
}
