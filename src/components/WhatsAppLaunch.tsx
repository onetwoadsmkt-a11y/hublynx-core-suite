import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useOrgAccess } from "@/hooks/useOrgAccess";
import { supabase } from "@/integrations/supabase/client";

const days = new Set(["2026-12-18","2026-12-21","2026-12-22","2026-12-23","2026-12-24","2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-04","2027-01-05","2027-01-06","2027-01-07","2027-01-08","2027-01-11"]);
const calendar = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
const art = "/launch/whatsapp-core-suite.webp";

export function WhatsAppLaunch(){
  const access=useOrgAccess();
  const org=access.activeOrg;
  if(!org || access.isLoading || org.support || org.readOnly || !access.hasModule("atendimento") || access.role==="guest") return null;
  return <Campaign key={org.id} org={org.id}/>;
}

function Campaign({org}:{org:string}){
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    let disposed=false,busy=false,checked="";
    const today=()=>calendar.format(new Date());
    if(today()>"2027-01-11")return;
    const idle=()=>!disposed&&document.visibilityState==="visible"&&!document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]');
    async function show(){
      const day=today();
      if(!days.has(day)){setOpen(false);return;}
      if(busy || checked===day || !idle())return;
      busy=true;
      try{
        const image=new Image();
        image.src=art;
        await image.decode();
        if(!idle() || today()!==day)return;
        const {data,error}=await (supabase as any).rpc("core_claim_wa_launch",{p_org:org});
        if(error || disposed)return;
        checked=day;
        if(data===true && today()===day)setOpen(true);
      }catch{ /* Não interromper o uso do CRM se a imagem falhar. */ }
      finally{busy=false;}
    }
    const timer=window.setTimeout(show,900);
    const interval=window.setInterval(show,60000);
    document.addEventListener("visibilitychange",show);
    return ()=>{disposed=true; window.clearTimeout(timer);window.clearInterval(interval);document.removeEventListener("visibilitychange",show);};
  },[org]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogContent className="max-h-[94dvh] w-[min(92vw,420px,63dvh)] max-w-none gap-0 overflow-y-auto rounded-2xl border-0 bg-[#061a39] p-0 text-white sm:rounded-2xl [&>button]:rounded-full [&>button]:bg-black/50 [&>button]:p-1.5 [&>button]:opacity-100">
      <DialogTitle className="sr-only">WhatsApp no card do lead</DialogTitle>
      <DialogDescription className="sr-only">Converse direto no card, use modelos de mensagem e acompanhe o histórico no CRM.</DialogDescription>
      <img className="block h-auto w-full" src={art} alt="Core Suite. Lançamento do Atendimento por WhatsApp. Converse direto no card do lead." width={1122} height={1402}/>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-4 pt-2 text-sm">
        <button type="button" className="px-2 py-2 text-white/90 hover:underline" onClick={()=>setOpen(false)}>Fechar</button>
        <Link to="/atendimento" className="rounded-lg bg-[#00d084] px-4 py-2 font-semibold text-[#071a3d]" onClick={()=>setOpen(false)}>Abrir Atendimento</Link>
      </div>
    </DialogContent>
  </Dialog>;
}
