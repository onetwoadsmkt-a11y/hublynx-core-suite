import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { rememberNext } from "@/lib/auth-redirect";
import { AppShell } from "@/components/AppShell";
import { ModuleManifest } from "@/components/modules/ModuleManifest";
import { ModuleGate } from "@/components/modules/ModuleGate";
import { AccessGate } from "@/components/access/AccessGate";
import { WorkspaceProvider } from "@/hooks/useWorkspace";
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
      <AppShell>
        <ModuleManifest />
        <AccessGate>
          <ModuleGate>
            <Outlet />
          </ModuleGate>
        </AccessGate>
      </AppShell>
    </WorkspaceProvider>
  );
}
