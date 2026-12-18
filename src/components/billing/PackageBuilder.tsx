import {useState} from "react"
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query"
import {useServerFn} from "@tanstack/react-start"
import {toast} from "sonner"
import {tiers,quote,propose,labels,costs,empty,type Choice,type Tier} from "@/lib/billing/catalog"
import {configurePackage,managePlanTeam,manageSalesFlows,type MyBilling} from "@/lib/billing/my-billing.functions"
import {brl} from "@/components/admin/subscriber-ui"
const names={extra:"Usuário completo",executors:"Executor de projeto",blocks:"10 projetos ativos",a100:"100 análises",a300:"300 análises",a500:"500 análises"}
const box="rounded-2xl border bg-card p-5 space-y-4 min-w-0"
const cta="rounded-xl px-4 py-3 bg-primary text-primary-foreground font-semibold disabled:opacity-50"
export function PackageBuilder({id,d,done}:{id:string;d:MyBilling;done:()=>void}){
 const qc=useQueryClient(),save=useServerFn(configurePackage)
 const u=d.consumption, current=d.selected
 const [choice,set]=useState<Choice>(()=>d.pending??current?.config??propose("advanced",u))
 const {config,bill}=quote(choice),tier=tiers[choice.tier]
 const excess=(Object.keys(labels) as (keyof typeof labels)[]).filter(k=>u[k]>config[k])
 const unchanged=current&&Object.keys(empty).every(key=>current.config[key as keyof typeof empty]===choice[key as keyof typeof empty])&&current.config.tier===choice.tier
 const update=useMutation({mutationFn:()=>save({data:{...choice,organizationId:id,revision:current?.revision??0,total:bill.total}}),
 onSuccess:async()=>{toast.success("Plano atualizado.");await Promise.all(["my-billing","my-org-access","billing-status","subscriber-hub","subscriber-detail","core-ai-plan"].map(key=>qc.invalidateQueries({queryKey:[key]})));done()},
 onError:(e:Error)=>{toast.error(e.message);void qc.invalidateQueries({queryKey:["my-billing",id]})}})
 return <fieldset className="min-w-0 space-y-5" disabled={update.isPending}>
 <div><h2 className="text-xl font-bold">Monte seu plano</h2><p className="text-sm text-muted-foreground">Todos incluem CRM, agenda e atendimento com um WhatsApp. Valores por empresa, por mês.</p></div>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 {(Object.keys(tiers) as Tier[]).map(key=>{
 const t=tiers[key],on=choice.tier===key
 return <button type="button" disabled={!!d.pending} aria-pressed={on} key={key} onClick={()=>set(current?.config.tier===key?current.config:propose(key,u))} className={box+" text-left flex flex-col items-start "+(on?"border-primary ring-2 ring-primary":"hover:border-primary")}>
 <span className="font-bold">{t.name} {current?.config.tier===key?"· Atual":key==="pro"?"· Recomendado":""}</span>
 <span className="text-2xl font-bold">{brl(t.price)}</span>
 <span className="flex-1 text-sm leading-6 text-muted-foreground">{t.included} usuários completos<br/>{t.funnels} {key==="basic"?"funil":"funis"} · {t.forms} {key==="basic"?"formulário":"formulários"}<br/>{t.rules} automações · {t.gb} GB<br/>
 {t.projects?<>{t.projects} projetos e portal<br/>{t.ai} análises Core AI<br/>{t.bots} fluxos de Sales Bot</>:"Sem adicionais, IA, projetos, portal ou bot"}</span>
 <span className="font-semibold text-sm">{on?"✓ Selecionado":"Selecionar"}</span></button>})}
 <section className={box+" flex flex-col"}><strong>Empresarial</strong><span className="text-xl font-bold">Sob consulta</span><p className="flex-1 text-sm text-muted-foreground">Todos os módulos, limites negociados e desenvolvimento sob medida para a sua operação.</p><a className="font-semibold underline text-sm" href="https://wa.me/5512982618659?text=Quero%20uma%20proposta%20Empresarial%20Core%20Suite" target="_blank" rel="noreferrer">Solicitar proposta</a></section>
 </div>
 <div className="grid items-start gap-4 md:grid-cols-2">
 <section className={box}><h3 className="font-bold">{choice.tier==="basic"?"Capacidade do Básico":"Personalize a capacidade"}</h3>
 {choice.tier!=="basic"&&<><p className="text-xs text-muted-foreground">Ao trocar de plano, sugerimos adicionais para cobrir o uso atual. As vagas contratadas são cobradas mesmo se estiverem livres.</p>
 {(Object.keys(costs) as (keyof typeof costs)[]).map(k=><label className="flex items-center justify-between gap-3 text-sm" key={k}><span>{names[k]}<small className="block text-muted-foreground">+ {brl(costs[k])} por unidade ou pacote</small></span>
 <input aria-label={names[k]} className="w-20 rounded-lg border bg-background p-2 text-center" type="number" min="0" max="999" disabled={!!d.pending} value={choice[k]} onFocus={e=>e.target.select()} onChange={e=>set({...choice,[k]:Math.min(999,Math.max(0,Math.floor(Number(e.target.value)||0)))})}/></label>)}</>}
 <h4 className="font-semibold text-sm border-t pt-3">Em uso / capacidade escolhida</h4>
 {(Object.keys(labels) as (keyof typeof labels)[]).map(k=><div key={k} className={"flex justify-between gap-2 text-sm "+(excess.includes(k)?"text-destructive font-bold":"")}><span>{labels[k]}</span><span>{k==="bytes"?(u[k]/1024**3).toFixed(2)+" / "+tier.gb+" GB":u[k]+" / "+(k==="guests"&&config.guests?"grátis":config[k])}</span></div>)}
 </section>
 <aside className={box+" md:sticky md:top-4"}><h3 className="font-bold">Resumo mensal · {d.org.name}</h3>
 {bill.lines.map(x=><div key={x.key} className="flex justify-between gap-2 text-sm"><span>{x.label}<small className="block text-muted-foreground">{x.detail}</small></span><strong>{brl(x.amount)}</strong></div>)}
 <div className="flex justify-between border-t pt-3 text-sm"><span>Mensalidade atual</span>{d.org.status==="trial"?"Em teste":brl(d.bill.total)}</div>
 <div aria-live="polite" className="flex justify-between text-lg font-bold"><span>Novo total</span>{brl(bill.total)}</div>
 <p className="text-sm text-muted-foreground">{d.org.status==="trial"?"A seleção não cobra agora. Conclua o pagamento em Meu plano.":d.plan.viaAsaas?"A alteração é imediata e vale para as próximas cobranças. Faturas emitidas permanecem iguais.":"Ao confirmar, a nova composição substitui o preço anterior no Core. Não haverá débito imediato."} {!current&&d.org.status!=="trial"&&" Revise os adicionais antes de substituir seu contrato atual."}</p>
 {excess.length>0&&<p role="alert" className="text-sm text-destructive">Para continuar, aumente a capacidade ou reduza o uso de {excess.map(k=>labels[k].toLowerCase()).join(", ")}. O consumo de IA é renovado no início do mês.</p>}
 {d.pending&&<p>Há uma alteração pendente. Confirme novamente para sincronizar.</p>}
 <button type="button" className={cta+" w-full"} disabled={!!unchanged||!!excess.length} onClick={()=>{if(window.confirm("Confirmar Core "+tier.name+" para "+d.org.name+" por "+brl(bill.total)+" ao mês, com os adicionais exibidos?"))update.mutate()}}>{update.isPending?"Salvando…":unchanged?"Plano atual":d.pending?"Retomar sincronização":"Confirmar plano"}</button>
 </aside></div></fieldset>
}
export function SalesFlows({id,max}:{id:string;max:number}){
 const fn=useServerFn(manageSalesFlows),qc=useQueryClient(),key=["sales-flows",id]
 const list=useQuery({queryKey:key,queryFn:()=>fn({data:{organizationId:id}})})
 const [word,setWord]=useState(""),[answer,setAnswer]=useState("")
 const save=useMutation({mutationFn:(v:{keyword:string;answer?:string;remove?:boolean})=>fn({data:{organizationId:id,...v}}),onSuccess:rows=>{qc.setQueryData(key,rows);setWord("");setAnswer("");void qc.invalidateQueries({queryKey:["my-billing",id]});toast.success("Fluxos atualizados.")},onError:(e:Error)=>toast.error(e.message)})
 return <section className={box}><h3 className="font-bold">Sales Bot · {list.data?.length??0} de {max} fluxos</h3>
 <p className="text-sm">O WhatsApp conectado responde a mensagens individuais que coincidam com a palavra-chave. A resposta de ausência tem prioridade. Máximo de uma resposta automática do bot por contato a cada minuto.</p>
 {list.isError&&<button onClick={()=>list.refetch()}>Recarregar fluxos</button>}
 {list.data?.map(row=><div key={row.keyword} className="flex justify-between gap-3 border-t pt-3 text-sm"><button onClick={()=>{setWord(row.keyword);setAnswer(row.answer)}} className="text-left break-all"><strong>{row.keyword}</strong> · Editar</button><button disabled={save.isPending} onClick={()=>{if(window.confirm("Remover a resposta para "+row.keyword+"?"))save.mutate({keyword:row.keyword,remove:true})}}>Remover</button></div>)}
 <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(window.confirm("Ativar a resposta automática para “"+word+"”?"))save.mutate({keyword:word,answer})}}>
 <input className="w-full rounded-lg border bg-background p-3" required aria-label="Palavra-chave" placeholder="Palavra-chave, por exemplo, orçamento" maxLength={70} value={word} onChange={e=>setWord(e.target.value)}/>
 <textarea required maxLength={1000} aria-label="Resposta" className="w-full rounded-lg border bg-background p-3" placeholder="Resposta automática" value={answer} onChange={e=>setAnswer(e.target.value)}/>
 <button className={cta} disabled={save.isPending||!answer.trim()||!word.trim()}>Salvar e ativar fluxo</button></form></section>
}
export function PlanTeam({id}:{id:string}){
 const fn=useServerFn(managePlanTeam),qc=useQueryClient(),key=["plan-team",id];
 const q=useQuery({queryKey:key,queryFn:()=>fn({data:{organizationId:id}})});
 const change=useMutation({mutationFn:(change:{member:string;active:boolean})=>fn({data:{organizationId:id,change}}),onError:(e:Error)=>toast.error(e.message),onSuccess:async rows=>{qc.setQueryData(key,rows);await Promise.all(["plan-choices","my-billing","subscriber-hub","subscriber-detail"].map(k=>qc.invalidateQueries({queryKey:[k]})));toast.success("Equipe atualizada.")}})
 return <section className={box}><h3 className="font-bold">Equipe e acessos</h3><p className="text-sm text-muted-foreground">Desativar libera a vaga e interrompe o acesso à empresa. Para reduzir a mensalidade, retire as vagas extras em Ajustar plano.</p>
 {q.isError&&<button onClick={()=>q.refetch()}>Tentar carregar a equipe novamente</button>}
 {q.data?.map(m=><div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm" key={m.id}><span>{m.name} · {m.kind}</span>
 {!m.admin&&<button className="rounded-lg border px-3 py-2" disabled={change.isPending} onClick={()=>{if(window.confirm((m.active?"Desativar":"Reativar")+" o acesso de "+m.name+" nesta empresa?"))change.mutate({member:m.id,active:!m.active})}}>{m.active?"Desativar":"Reativar"}</button>}</div>)}</section>
}
