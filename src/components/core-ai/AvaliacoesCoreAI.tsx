import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Linha = { id: string; user_id: string; pergunta: string; resposta: string | null; modulo: string | null; util: boolean; comentario: string | null; created_at: string };

/** Configurações › Core AI › Avaliações: o que a equipe marcou como útil / não útil no chat. */
export function AvaliacoesCoreAI({ org }: { org: string }) {
  const [filtro, setFiltro] = useState<"ruins" | "todas">("ruins");
  const q = useQuery({
    queryKey: ["core-ai-feedback", org],
    queryFn: async () => {
      const db = supabase as any;
      const { data, error } = await db
        .from("core_ai_feedback")
        .select("id,user_id,pergunta,resposta,modulo,util,comentario,created_at")
        .eq("organization_id", org)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      const ids = [...new Set((data ?? []).map((r: Linha) => r.user_id))];
      const { data: pessoas } = ids.length ? await db.from("profiles").select("id,full_name").in("id", ids) : { data: [] };
      const nomes = Object.fromEntries((pessoas ?? []).map((p: { id: string; full_name: string | null }) => [p.id, p.full_name ?? ""]));
      return { linhas: (data ?? []) as Linha[], nomes: nomes as Record<string, string> };
    },
  });
  if (q.isError)
    return <p className="text-destructive">Avaliações indisponíveis. Rode a migração 52 no Supabase.</p>;
  if (q.isLoading) return <p>Carregando...</p>;
  const linhas = q.data?.linhas ?? [];
  const boas = linhas.filter((l) => l.util).length;
  const ruins = linhas.length - boas;
  const vis = filtro === "ruins" ? linhas.filter((l) => !l.util) : linhas;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm">
        <span className="flex items-center gap-1 font-semibold text-emerald-700"><ThumbsUp size={16} /> {boas} úteis</span>
        <span className="flex items-center gap-1 font-semibold text-red-700"><ThumbsDown size={16} /> {ruins} não ajudaram</span>
        <span className="text-muted-foreground">Últimas 300 avaliações do chat do Core AI.</span>
        <div className="ml-auto flex gap-1">
          {(["ruins", "todas"] as const).map((f) => (
            <button key={f} aria-pressed={filtro === f} onClick={() => setFiltro(f)}
              className={"rounded-lg px-3 py-1.5 text-xs font-medium " + (filtro === f ? "bg-[#00594D] text-white" : "border hover:bg-muted")}>
              {f === "ruins" ? "Só as que não ajudaram" : "Todas"}
            </button>
          ))}
        </div>
      </div>
      {!vis.length && <p className="text-muted-foreground">Nenhuma avaliação {filtro === "ruins" ? "negativa " : ""}ainda.</p>}
      {vis.map((l) => (
        <article key={l.id} className="rounded-xl border bg-card p-4 text-sm [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {l.util ? <ThumbsUp size={14} className="text-emerald-700" /> : <ThumbsDown size={14} className="text-red-700" />}
            <span>{new Date(l.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span>
            {q.data?.nomes[l.user_id] && <span>· {q.data.nomes[l.user_id]}</span>}
            {l.modulo && <span className="rounded bg-muted px-1.5 py-px">{l.modulo}</span>}
          </div>
          <p className="mt-2 font-semibold">“{l.pergunta}”</p>
          {l.comentario && <p className="mt-1 text-red-800 dark:text-red-300">Esperava: {l.comentario}</p>}
          {l.resposta && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-muted-foreground">Ver a resposta dada</summary>
              <p className="mt-1 whitespace-pre-wrap text-xs">{l.resposta}</p>
            </details>
          )}
        </article>
      ))}
    </section>
  );
}
