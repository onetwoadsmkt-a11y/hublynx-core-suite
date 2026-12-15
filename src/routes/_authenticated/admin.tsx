import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Central Administrativa — Hublynx" },
      {
        name: "description",
        content: "Métricas, assinaturas, planos e e-mail do Core Suite.",
      },
      { property: "og:title", content: "Central Administrativa — Hublynx" },
      {
        property: "og:description",
        content: "Gestão da plataforma: empresas, módulos, preços e assinaturas.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) throw redirect({ to: "/auth" });
    const [{ data: role }, { data: platform }] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", u.user.id).eq("role", "admin").maybeSingle(),
      supabase.from("platform_admins" as any).select("user_id").eq("user_id", u.user.id).maybeSingle(),
    ]);
    if (!role && !platform) throw redirect({ to: "/dashboard" });
  },
  component: AdminLayout,
  errorComponent: ({ error }) => <div className="p-6 text-destructive">{error instanceof Error ? error.message : String(error)}</div>,
  notFoundComponent: () => <div className="p-6">Não encontrado.</div>,
});

function AdminLayout() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6">
      <Outlet />
    </div>
  );
}
