import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { rememberNext } from "@/lib/auth-redirect";
import { CoreAIChat } from "@/components/CoreAIChat";
import { AppShell } from "@/components/AppShell";
import { ModuleManifest } from "@/components/modules/ModuleManifest";
import { ModuleGate } from "@/components/modules/ModuleGate";
import { AccessGate } from "@/components/access/AccessGate";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sparkles, Target, Zap, Users, Clock } from "lucide-react";
import coreLogo from "@/assets/core-suite-logo.svg";
import { WorkspaceProvider, useWorkspace } from "@/hooks/useWorkspace";
import { BrandTheme } from "@/components/BrandTheme";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // Sessão local (sem ida ao servidor): antes era getUser(), uma chamada à rede a cada
    // troca de tela — no celular atrasava a abertura e cada navegação. Quem confere o
    // acesso de verdade são o banco (RLS) e as funções do servidor.
    const { data: s } = await supabase.auth.getSession();
    let user = s.session?.user ?? null;
    if (!user) {
      const { data, error } = await supabase.auth.getUser();
      user = error ? null : data.user;
    }
    const data = { user };
    if (!data.user) {
      // depois do login, volta para a página que foi aberta (ex.: link do projeto)
      rememberNext(location.href);
      throw redirect({ to: "/auth" });
    }
    return { user: data.user! };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Rotas do PWA mobile (/app/*) rodam fora do AppShell desktop.
  if (pathname.startsWith("/app")) {
    return (
      <WorkspaceProvider key={user.id} userId={user.id}>
        <BrandTheme />
        <CoreAILaunch userId={user.id} />
        <ModuleManifest />
        <AccessGate>
          <Outlet />
        </AccessGate>
      </WorkspaceProvider>
    );
  }
  return (
    <WorkspaceProvider key={user.id} userId={user.id}>
      <BrandTheme />
        <CoreAILaunch userId={user.id} />
      <AppShell>
        <ModuleManifest />
        <AccessGate>
          <ModuleGate>
            <Outlet />
            <CoreAIChat />
          </ModuleGate>
        </AccessGate>
      </AppShell>
    </WorkspaceProvider>
  );
}

function CoreAILaunch({ userId }: { userId: string }) {
  const { activeOrganizationId, isLoading } = useWorkspace();
  const eligible = !isLoading && activeOrganizationId === "bb176c8f-59db-4d67-89ba-9ef29767ae29";
  const key = "core-ai-launch-v1:" + userId;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!eligible) { setOpen(false); return; }
    try { setOpen(localStorage.getItem(key) !== "seen"); } catch { setOpen(true); }
  }, [eligible, key]);
  const dismiss = () => { try { localStorage.setItem(key, "seen"); } catch {} setOpen(false); };
  return (
    <Dialog open={eligible && open} onOpenChange={(value) => { if (!value) dismiss(); }}>
      <DialogContent className="max-w-[720px] max-h-[90dvh] overflow-y-auto rounded-2xl p-0 border-0">
        <div className="relative overflow-hidden bg-[#F8FAFC] text-[#071A3D] p-6 sm:p-9">
          <img src={coreLogo} alt="Core Suite" className="h-9 max-w-[210px] object-contain object-left mb-6" />
          <div className="grid sm:grid-cols-2 gap-5 items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-[#00D084] px-3 py-1 text-xs font-bold text-[#071A3D]">NOVIDADE <Sparkles size={14}/></span>
              <DialogTitle className="mt-3 text-4xl font-bold leading-tight">Chegou a<br/>Core <span className="text-[#008F60]">AI</span></DialogTitle>
              <DialogDescription className="mt-3 text-base font-semibold text-[#071A3D]">Análise de qualificação de leads com Inteligência Artificial.</DialogDescription>
              <p className="mt-3 text-sm">Use o Gemini para analisar o perfil do lead e receber um diagnóstico comercial com sugestões de abordagem.</p>
            </div>
            <div className="rounded-3xl bg-[#D9F8EC] p-5">
              <div className="rounded-2xl bg-white p-5 shadow-lg">
                <div className="flex items-center gap-3 font-bold text-xl"><span className="rounded-xl bg-[#071A3D] p-3 text-white"><Sparkles/></span> Core AI</div>
                <p className="text-sm mt-2">Análise de leads</p>
                <div className="flex items-end gap-3 h-24 mt-3" aria-hidden="true">{[28,45,65,90].map(h=><div key={h} className="flex-1 rounded-md bg-[#00D084]" style={{height:h}}/>)}</div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-6 text-center text-xs font-semibold">
            <div><Target className="mx-auto mb-2 text-[#008F60]"/>Mais qualificação</div>
            <div><Zap className="mx-auto mb-2 text-[#2563EB]"/>Decisões mais rápidas</div>
            <div><Users className="mx-auto mb-2 text-[#008F60]"/>Foco em oportunidades</div>
            <div><Clock className="mx-auto mb-2 text-[#2563EB]"/>Análise em segundos</div>
          </div>
          <button type="button" onClick={dismiss} className="block mx-auto rounded-full bg-[#00D084] text-[#071A3D] font-bold px-8 py-3">Conhecer a novidade</button>
          <p className="text-center text-xs mt-4">Funcionalidade em teste (versão inicial).<br/>Sua opinião é importante para as próximas melhorias.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
