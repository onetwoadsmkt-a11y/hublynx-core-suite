import "@/components/core-ai.css";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { CoreAIKnowledge } from "@/components/CoreAIKnowledge";
import { useAccess } from "@/hooks/useAccess";
import { useWorkspace } from "@/hooks/useWorkspace";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações — Hublynx Core" }] }),
  component: ConfigLayout,
});

const TABS = [
  { to: "/configuracoes", label: "Geral", adminOnly: false },
  { to: "/configuracoes/integracoes", label: "Integrações", adminOnly: false },
  { to: "/configuracoes/modelos", label: "Modelos de projeto", adminOnly: false },
  { to: "/configuracoes/modulos", label: "Módulos", adminOnly: true },
  { to: "/configuracoes/aparencia", label: "Aparência", adminOnly: false, orgAdminOnly: true },
  { to: "/configuracoes/consumo", label: "Consumo", adminOnly: false, orgAdminOnly: true },
];

function ConfigLayout() {
  const { isAdmin } = useAccess();
  const { role, activeOrganizationId } = useWorkspace();
  const href = useRouterState({select:s=>s.location.href});
  const [coreAI,setCoreAI] = useState(false);
  useEffect(()=>{setCoreAI(new URLSearchParams(href.split("?")[1]?.split("#")[0]??"").get("tab")==="core-ai");},[href]);
  const isOrgAdmin = role === "org_admin" || role === "super_admin";
  const tabs = TABS.filter(
    (t) => (!t.adminOnly || isAdmin) && (!("orgAdminOnly" in t && t.orgAdminOnly) || isOrgAdmin || isAdmin),
  );
  return (
    <div className="flex min-h-screen flex-col">
      <nav className="border-b bg-card px-1 sm:px-4">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-1">
          {tabs.map((t) => (
            <Link
              key={t.to}
              onClick={() => setCoreAI(false)}
              to={t.to}
              activeOptions={{ exact: true }}
              className="border-b-2 border-transparent px-2 py-2 sm:px-4 sm:py-3 text-sm text-muted-foreground transition-colors hover:text-foreground [&.active]:border-primary [&.active]:text-foreground"
            >
              {t.label}
            </Link>
          ))}
          {activeOrganizationId === "bb176c8f-59db-4d67-89ba-9ef29767ae29" && <button onClick={()=>setCoreAI(true)} className={"border-b-2 px-2 py-2 sm:px-4 sm:py-3 text-sm font-semibold "+(coreAI?"border-[#00D084] text-emerald-800 dark:text-emerald-300":"border-transparent text-muted-foreground")}>Core AI</button>}
        </div>
      </nav>
      {coreAI && activeOrganizationId === "bb176c8f-59db-4d67-89ba-9ef29767ae29" ? <CoreAIKnowledge key={activeOrganizationId}/> : <Outlet />}
    </div>
  );
}
