import { useQuery } from "@tanstack/react-query";
import { Conversation } from "./WhatsAppInbox";
import { api, Notice } from "./WhatsAppTools";

export default function LeadChatBody({org,leadId}:{org:string;leadId:string}){
  const cfg=useQuery({queryKey:["core-wa",org,false],queryFn:()=>api(org,"load"),retry:false,gcTime:0});
  const ready=!!cfg.data?.configured && !!cfg.data?.acknowledged;
  const person=useQuery({queryKey:["wa-recipient",org,leadId],queryFn:()=>api(org,"recipient",{leadId}),enabled:ready,retry:false,gcTime:0});
  const status=useQuery({queryKey:["wa-state",org],queryFn:()=>api(org,"status"),enabled:ready,refetchInterval:45000,retry:false,gcTime:0});
  if(cfg.error||person.error) return <p className="p-4 text-sm" role="alert">{(cfg.error||person.error)?.message}</p>;
  if(cfg.isPending) return <p className="p-4 text-sm">Consultando Atendimento…</p>;
  if(!cfg.data?.available) return <p className="p-4 text-sm">WhatsApp indisponível nesta empresa.</p>;
  if(!cfg.data.acknowledged) return <div className="min-h-0 overflow-y-auto p-3"><Notice org={org} reload={cfg.refetch}/></div>;
  if(!cfg.data.configured) return <p className="p-4 text-sm">Configure a conexão em Atendimento.</p>;
  if(person.isPending) return <p className="p-4 text-sm">Carregando contato…</p>;
  const lead=person.data?.lead;
  if(!lead?.phone) return <p>Confira o telefone do lead.</p>;
  return <Conversation key={lead.phone} org={org} api={api} connected={!status.error&&status.data?.state==="open"} peer={{phone:lead.phone,contact:lead.name}} lead={lead} back={()=>{}}/>;
}