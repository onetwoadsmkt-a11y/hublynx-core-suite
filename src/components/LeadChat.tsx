import { lazy, Suspense, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useOrgAccess } from "@/hooks/useOrgAccess";

const LeadChatBody=lazy(()=>import("./LeadChatBody"));
export function useLeadChatAccess(){
  const access=useOrgAccess();
  return access.activeOrg && !access.activeOrg.support && !access.activeOrg.readOnly &&
    access.hasModule("crm") && access.hasModule("atendimento") && access.role!=="guest" ? access.activeOrg.id : null;
}
export function LeadChat({id}:{id:string}){
  const org=useLeadChatAccess();
  if(!org) return null;
  return <Suspense fallback={<p className="p-4 text-sm">Abrindo conversa…</p>}>
    <LeadChatBody key={org+id} org={org} leadId={id}/>
  </Suspense>;
}
export function LeadChatButton({id,name}:{id:string;name:string}){
  const org=useLeadChatAccess();
  const [open,setOpen]=useState(false);
  if(!org) return null;
  return <div className="ml-auto" onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <button type="button" onClick={()=>setOpen(true)} aria-label={"Abrir chat de WhatsApp com "+name}
      className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300">
      <MessageCircle className="size-3.5"/>WhatsApp
    </button>
    {open&&<Dialog open onOpenChange={setOpen}>
      <DialogContent className="flex h-[min(86dvh,690px)] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-xl p-0">
        <DialogTitle className="border-b px-4 py-3 text-base">WhatsApp · Chat do lead</DialogTitle>
        <LeadChat id={id}/>
      </DialogContent>
    </Dialog>}
  </div>;
}
