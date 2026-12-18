export const tiers={
 basic:{name:"Básico",price:99.90,included:2,projects:0,ai:0,forms:1,rules:2,bots:0,funnels:1,gb:1},
 advanced:{name:"Avançado",price:169.90,included:3,projects:10,ai:50,forms:5,rules:15,bots:2,funnels:3,gb:5},
 pro:{name:"Pro",price:299.90,included:5,projects:50,ai:500,forms:20,rules:50,bots:10,funnels:10,gb:15}
} as const;
export type Tier=keyof typeof tiers;
export const costs={extra:39.9,executors:14.9,blocks:34.9,a100:29.9,a300:69.9,a500:109.9}
export const empty={extra:0,executors:0,blocks:0,a100:0,a300:0,a500:0}
export type Choice=typeof empty & {tier:Tier}
export function quote(c:Choice){
 const t=tiers[c.tier], basic=c.tier==="basic";
 const v=basic?empty:c;
 const round=(n:number)=>Math.round(n*100)/100;
 const aiPrice=round(v.a100*costs.a100+v.a300*costs.a300+v.a500*costs.a500);
 const ai=t.ai+100*v.a100+300*v.a300+500*v.a500,full=t.included+v.extra,projects=t.projects+10*v.blocks;
 const config={...c,...v,full,ai,projects,aiPrice,forms:t.forms,rules:t.rules,bots:t.bots,funnels:t.funnels,bytes:t.gb*1024**3,guests:basic?0:2147483647};
 const lines=[
 {key:"base",label:"Core "+t.name,detail:t.included+" usuários completos incluídos",amount:t.price},
 {key:"full",label:"Usuários completos extras",detail:String(v.extra),amount:round(v.extra*costs.extra)},
 {key:"project",label:"Executores",detail:String(v.executors),amount:round(v.executors*costs.executors)},
 {key:"blocks",label:"Projetos adicionais",detail:String(10*v.blocks),amount:round(v.blocks*costs.blocks)},
 {key:"ai",label:"Core AI",detail:ai+" análises por mês",amount:aiPrice}
 ].filter(x=>x.key==="base"||x.amount>0||x.key==="ai"&&ai>0).map(x=>({...x,free:x.amount===0}));
 return {config,bill:{lines,total:round(lines.reduce((s,l)=>s+l.amount,0)),counted:full+v.executors,free:t.included,capped:0}}
}
export type Package={config:ReturnType<typeof quote>["config"];monthly:number;revision:number};
export const labels={full:"Usuários completos",executors:"Executores",guests:"Convidados",projects:"Projetos ativos",forms:"Formulários publicados",funnels:"Funis",rules:"Automações ativas",bots:"Fluxos do Sales Bot",bytes:"Armazenamento",ai:"Análises neste mês"}
export type Consumption=Record<keyof typeof labels,number>;
export function propose(tier:Tier,u:Consumption):Choice{
 if(tier==="basic")return {...empty,tier}
 const t=tiers[tier],ai=Math.ceil(Math.max(0,u.ai-t.ai)/100),rest=ai%5;
 return {...empty,tier,extra:Math.max(0,u.full-t.included),executors:u.executors,blocks:Math.max(0,Math.ceil((u.projects-t.projects)/10)),a500:Math.floor(ai/5),a300:rest>=3?1:0,a100:rest%3};
}
