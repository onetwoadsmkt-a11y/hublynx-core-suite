import "@/components/core-ai.css";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Sparkles,
  Target,
  FileText,
  ClipboardList,
  Megaphone,
  Users,
  Settings,
  BookOpen,
  ThumbsUp,
} from "lucide-react";
import { AvaliacoesCoreAI } from "@/components/core-ai/AvaliacoesCoreAI";
import { useWorkspace } from "@/hooks/useWorkspace";
import { supabase } from "@/integrations/supabase/client";
const sections = [
  { id: "icp", name: "ICP", icon: Target },
  { id: "documents", name: "Documentos", icon: FileText },
  { id: "forms", name: "Formulários", icon: ClipboardList },
  { id: "campaigns", name: "Campanhas", icon: Megaphone },
  { id: "commercial", name: "Comercial", icon: Users },
  { id: "glossary", name: "Glossário", icon: BookOpen },
  { id: "instructions", name: "Configuração da IA", icon: Settings },
  { id: "feedback", name: "Avaliações", icon: ThumbsUp },
];
type Entry = { id: string; category: string; title: string; content: string };
export function CoreAIKnowledge() {
  const {
    activeOrganizationId: org,
    activeOrganization,
    role,
  } = useWorkspace();
  const admin = role === "org_admin" || role === "super_admin";
  const qc = useQueryClient();
  const [tab, setTab] = useState("overview");
  const [draft, setDraft] = useState({ id: "", title: "", content: "" });
  const [error, setError] = useState("");
  const key = ["core-ai-knowledge", org];
  const query = useQuery({
    queryKey: key,
    enabled: !!org,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("core_ai_knowledge")
        .select("id,category,title,content")
        .eq("organization_id", org)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Entry[];
    },
  });
  const rows = query.data ?? [];
  const save = useMutation({
    mutationFn: async () => {
      if (!org || !admin || !draft.title.trim() || !draft.content.trim())
        throw new Error("Preencha título e conteúdo.");
      const table = (supabase as any).from("core_ai_knowledge");
      const payload = {
        title: draft.title.trim(),
        content: draft.content.trim(),
      };
      const { error } = await (draft.id
        ? table
            .update(payload)
            .eq("id", draft.id)
            .eq("organization_id", org)
            .select()
            .single()
        : table
            .insert({ ...payload, organization_id: org, category: tab })
            .select()
            .single());
      if (error) throw error;
    },
    onSuccess: () => {
      setDraft({ id: "", title: "", content: "" });
      setError("");
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e: any) => setError(e.message ?? "Erro ao salvar"),
  });
  if (!org) return null;
  return (
    <main className="mx-auto w-full min-w-0 max-w-7xl space-y-5 pt-5 pb-36 text-foreground md:pb-24">
      <header className="core-ai-wave core-ai-hero rounded-2xl p-5 md:p-8">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <Sparkles className="shrink-0 text-[#35F5B0]" /> Core AI
          <span className="ml-2 truncate border-l border-white/30 pl-4 text-sm font-normal text-emerald-100">
            {activeOrganization?.name}
          </span>
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight md:text-3xl">
          Base de conhecimento
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-emerald-50 md:max-w-[54%]">
          Organize o perfil ideal, os documentos e as informações comerciais que
          orientam a análise dos leads.
        </p>
      </header>
      <nav
        aria-label="Base de conhecimento"
        className="flex flex-wrap gap-1 rounded-2xl border bg-card p-1.5 shadow-sm"
      >
        {[{ id: "overview", name: "Visão geral" }, ...sections].map((s) => (
          <button
            key={s.id}
            aria-pressed={tab === s.id}
            onClick={() => {
              setTab(s.id);
              setDraft({ id: "", title: "", content: "" });
              setError("");
            }}
            className={
              "grow rounded-xl px-3 py-2.5 text-sm font-medium transition-colors " +
              (tab === s.id
                ? "bg-[#00594D] text-white"
                : "text-muted-foreground hover:bg-muted hover:text-foreground")
            }
          >
            {s.name}
          </button>
        ))}
      </nav>
      {query.isError && (
        <p role="alert" className="text-destructive">
          Não foi possível carregar a base.
        </p>
      )}
      {query.isError ? null : query.isLoading ? (
        <p>Carregando...</p>
      ) : tab === "feedback" ? (
        admin ? <AvaliacoesCoreAI org={org} /> : <p className="text-muted-foreground">Só administradores veem as avaliações.</p>
      ) : tab === "overview" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {sections
            .filter((s) => s.id !== "instructions" && s.id !== "feedback")
            .map((s) => {
              const count =
                s.id === "documents" &&
                rows.some(
                  (r) =>
                    r.category === "documents" &&
                    r.title.startsWith(
                      "Grupo Action RH — Relatório ValeSafe — página ",
                    ),
                )
                  ? rows.filter(
                      (r) =>
                        r.category === "documents" &&
                        !r.title.startsWith(
                          "Grupo Action RH — Relatório ValeSafe — página ",
                        ),
                    ).length + 1
                  : rows.filter((r) => r.category === s.id).length;
              return (
                <button
                  key={s.id}
                  onClick={() => setTab(s.id)}
                  className="group min-w-0 rounded-2xl border bg-card p-3 text-left shadow-sm transition hover:border-emerald-500 hover:shadow-md sm:p-5"
                >
                  <span className="flex items-center justify-between">
                    <span className="rounded-xl bg-emerald-500/10 p-2 text-emerald-700 dark:text-emerald-300">
                      <s.icon size={20} />
                    </span>
                    <ArrowUpRight
                      size={17}
                      className="text-muted-foreground group-hover:text-emerald-600"
                    />
                  </span>
                  <span className="mt-4 block text-sm font-semibold">
                    {s.name}
                  </span>
                  <span className="mt-1 flex flex-wrap items-baseline gap-2">
                    <strong className="text-2xl tabular-nums">{count}</strong>
                    <span className="text-xs text-muted-foreground">
                      {count === 1 ? "registro" : "registros"}
                    </span>
                  </span>
                </button>
              );
            })}
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section
            className={
              "min-w-0 space-y-3 [overflow-wrap:anywhere] " +
              (admin ? "" : "lg:col-span-2")
            }
          >
            {rows
              .filter((r) => r.category === tab)
              .map((r) => (
                <article key={r.id} className="rounded-xl border bg-card p-4">
                  <h3 className="font-semibold">{r.title}</h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm">
                    {r.content}
                  </p>
                  {admin && (
                    <button
                      className="mt-3 text-sm font-medium text-emerald-700 dark:text-emerald-300"
                      onClick={() => setDraft(r)}
                    >
                      Editar
                    </button>
                  )}
                </article>
              ))}
            {!rows.some((r) => r.category === tab) && (
              <p className="text-muted-foreground">
                Nenhum registro cadastrado.
              </p>
            )}
          </section>
          {admin && (
            <form
              className="space-y-3 rounded-xl border bg-card p-5"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <h3 className="font-semibold">
                {draft.id ? "Editar registro" : tab === "glossary" ? "Novo termo" : "Novo registro"}
              </h3>
              {tab === "glossary" && (
                <p className="text-xs text-muted-foreground">
                  Ensine ao Core AI o vocabulário da empresa: nome de etapa, sigla, apelido de campanha ou quem é quem
                  na equipe. Ex.: termo “COF enviada” → significado “Circular de Oferta de Franquia enviada ao lead;
                  próxima etapa é a reunião de fechamento”.
                </p>
              )}
              <label className="block text-sm">
                {tab === "glossary" ? "Termo" : "Título"}
                <input
                  required
                  maxLength={200}
                  className="mt-1 w-full rounded-md border bg-background p-2"
                  value={draft.title}
                  onChange={(e) =>
                    setDraft({ ...draft, title: e.target.value })
                  }
                />
              </label>
              <label className="block text-sm">
                {tab === "glossary" ? "Significado" : "Conteúdo"}
                <textarea
                  required
                  maxLength={20000}
                  rows={10}
                  className="mt-1 w-full rounded-md border bg-background p-2"
                  value={draft.content}
                  onChange={(e) =>
                    setDraft({ ...draft, content: e.target.value })
                  }
                />
              </label>
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
              <button
                disabled={save.isPending}
                className="core-ai-wave rounded-xl px-6 py-2.5 font-semibold disabled:opacity-60"
              >
                {save.isPending ? "Salvando..." : "Salvar"}
              </button>
            </form>
          )}
        </div>
      )}
    </main>
  );
}
