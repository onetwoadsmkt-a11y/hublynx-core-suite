import {
  createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getMyOrgAccess, type OrgSummary } from "@/lib/org/org.functions";
import { trialHasExpired } from "@/lib/org/trial-rules";

const STORAGE_KEY = "hublynx-active-organization";
const SUPPORT_KEY = "hublynx-support-organization";
/** Cache legado apagado ao sair; a marca exibida vem da empresa validada. */
export const BRAND_CACHE_KEY = "hublynx-brand-cache";

export type BrandInfo = {
  logoUrl: string | null;
  brandColor: string | null;
  darkStyle?: "marca" | "preto" | "cards";
  darkText?: "branco" | "marca";
  logoDarkUrl?: string | null;
};

export function clearBrandCache() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(BRAND_CACHE_KEY) || key.startsWith(STORAGE_KEY)) localStorage.removeItem(key);
    }
  } catch {
    /* ignora */
  }
}

export type OrganizationOption = {
  id: string;
  name: string;
  slug: string | null;
  status: string;
  trialExpiresAt: string | null;
  role: string;
  modules: string[];
  /** White label da empresa. */
  logoUrl: string | null;
  brandColor: string | null;
  darkStyle?: "marca" | "preto" | "cards";
  darkText?: "branco" | "marca";
  logoDarkUrl?: string | null;
  /** Administrador da plataforma atendendo esta empresa (não é membro dela). */
  support: boolean;
  /** Pagamento atrasado além da tolerância: só consulta. */
  readOnly: boolean;
  billing: OrgSummary["billing"];
};

type WorkspaceContextValue = {
  /** Empresas (organizações) que o usuário pode acessar. */
  organizations: OrganizationOption[];
  /** Alias legado — mesma lista de organizações. */
  workspaces: OrganizationOption[];
  activeOrganization: OrganizationOption | null;
  activeOrganizationId: string | null;
  /** Alias legado. */
  activeWorkspace: OrganizationOption | null;
  activeWorkspaceId: string | null;
  role: string | null;
  isSuperAdmin: boolean;
  /** Marca da empresa ativa, após verificar o acesso da identidade atual. */
  brand: BrandInfo | null;
  setActiveOrganization: (id: string) => void;
  /** Alias legado. */
  setActiveWorkspace: (id: string) => void;
  isLoading: boolean;
  isError: boolean;
  retryAccess: () => void;
};

const EMPTY: WorkspaceContextValue = {
  organizations: [],
  workspaces: [],
  activeOrganization: null,
  activeOrganizationId: null,
  activeWorkspace: null,
  activeWorkspaceId: null,
  role: null,
  isSuperAdmin: false,
  brand: null,
  setActiveOrganization: () => {},
  setActiveWorkspace: () => {},
  isLoading: false,
  isError: false,
  retryAccess: () => {},
};

const Ctx = createContext<WorkspaceContextValue>(EMPTY);

export function WorkspaceProvider({ children, userId }: { children: ReactNode; userId: string }) {
  const qc = useQueryClient();
  const fn = useServerFn(getMyOrgAccess);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try { return localStorage.getItem(`${STORAGE_KEY}:${userId}`); } catch { return null; }
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-org-access", userId],
    queryFn: async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session?.access_token || s.session.user.id !== userId) throw new Error("Sessão indisponível. Entre novamente.");
      return fn();
    },
    staleTime: 5 * 60_000,
    refetchInterval: 60_000,
    retry: 1,
  });

  const organizations = useMemo<OrganizationOption[]>(
    () =>
      ((data?.organizations ?? []) as OrgSummary[]).map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        status: o.status,
        trialExpiresAt: o.trialExpiresAt,
        role: o.role,
        modules: o.modules,
        logoUrl: o.logoUrl ?? null,
        brandColor: o.brandColor ?? null,
        darkStyle: o.darkStyle === "preto" || o.darkStyle === "cards" ? o.darkStyle : "marca",
        darkText: o.darkText === "marca" ? "marca" : "branco",
        logoDarkUrl: o.logoDarkUrl ?? null,
        support: !!o.support,
        readOnly: !!o.readOnly,
        billing: o.billing ?? null,
      })),
    [data],
  );

  const isSuper = !!data?.isSuperAdmin;
  // Conta da plataforma: abre na Central Administrativa, sem empresa. Ela entra numa
  // empresa só pelo modo suporte, escolhido na hora (fica na aba, não volta sozinho).
  const [supportId, setSupportId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try { return sessionStorage.getItem(`${SUPPORT_KEY}:${userId}`); } catch { return null; }
  });

  // Valida a empresa persistida; se o usuário não pertence mais, escolhe uma válida.
  const activeOrganization = useMemo(() => {
    if (organizations.length === 0) return null;
    const org = isSuper
      ? organizations.find((o) => o.id === supportId) ?? null
      : organizations.find((o) => o.id === selectedId) ?? organizations[0];
    if (!org) return null;
    return org.status === "trial" && trialHasExpired(org.trialExpiresAt)
      ? { ...org, status: "expired", modules: [] } : org;
  }, [organizations, selectedId, supportId, isSuper]);

  // Administrador da plataforma: o banco só mostra os dados da empresa escolhida
  // (modo suporte para assinantes; a própria empresa sem mistura).
  const [supportSynced, setSupportSynced] = useState<string | null>(null);
  useEffect(() => {
    if (!isSuper || isLoading) return;
    const target = activeOrganization?.id ?? null;
    const key = target ?? "central";
    if (supportSynced === key) return;
    let alive = true;
    (supabase as any)
      .rpc("set_support_org", { _org: target })
      .then(() => {
        if (!alive) return;
        setSupportSynced(key);
        qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "my-org-access" });
      });
    return () => {
      alive = false;
    };
  }, [isSuper, isLoading, activeOrganization?.id, supportSynced, qc]);

  useEffect(() => {
    if (!activeOrganization || typeof window === "undefined") return;
    try {
      localStorage.setItem(
        `${BRAND_CACHE_KEY}:${userId}`,
        JSON.stringify({ logoUrl: activeOrganization.logoUrl, brandColor: activeOrganization.brandColor, darkStyle: activeOrganization.darkStyle ?? "marca" }),
      );
    } catch {
      /* ignora */
    }
  }, [activeOrganization?.id, activeOrganization?.logoUrl, activeOrganization?.brandColor, activeOrganization?.darkStyle]);

  useEffect(() => {
    if (!activeOrganization || isSuper) return;
    if (activeOrganization.id !== selectedId) setSelectedId(activeOrganization.id);
    if (typeof window !== "undefined") localStorage.setItem(`${STORAGE_KEY}:${userId}`, activeOrganization.id);
  }, [activeOrganization, selectedId, isSuper]);

  const setActiveOrganization = useCallback(
    (id: string) => {
      if (isSuper) {
        const next = id && organizations.some((org) => org.id === id) ? id : null;
        if (next === supportId) return;
        setSupportId(next);
        try {
          if (next) sessionStorage.setItem(`${SUPPORT_KEY}:${userId}`, next);
          else sessionStorage.removeItem(`${SUPPORT_KEY}:${userId}`);
        } catch { /* ignora */ }
        qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "my-org-access" });
        return;
      }
      if (id === selectedId || !organizations.some((org) => org.id === id)) return;
      setSelectedId(id);
      if (typeof window !== "undefined") localStorage.setItem(`${STORAGE_KEY}:${userId}`, id);
      // Troca de empresa refaz todas as telas dependentes de dados da empresa.
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "my-org-access" });
    },
    [qc, selectedId, supportId, isSuper, userId, organizations],
  );

  const value: WorkspaceContextValue = {
    organizations,
    workspaces: organizations,
    activeOrganization,
    activeOrganizationId: activeOrganization?.id ?? null,
    activeWorkspace: activeOrganization,
    activeWorkspaceId: activeOrganization?.id ?? null,
    role: activeOrganization?.role ?? null,
    isSuperAdmin: !!data?.isSuperAdmin,
    brand: activeOrganization
      ? {
          logoUrl: activeOrganization.logoUrl,
          brandColor: activeOrganization.brandColor,
          darkStyle: activeOrganization.darkStyle ?? "marca",
          darkText: activeOrganization.darkText ?? "branco",
          logoDarkUrl: activeOrganization.logoDarkUrl ?? null,
        }
      : null,
    setActiveOrganization,
    setActiveWorkspace: setActiveOrganization,
    isLoading,
    isError,
    retryAccess: () => { void refetch(); },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace() {
  return useContext(Ctx);
}

export const useOrganization = useWorkspace;
