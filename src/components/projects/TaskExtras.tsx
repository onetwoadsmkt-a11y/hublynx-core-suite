import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, HelpCircle, Link2, ListChecks, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/**
 * Checklist (itens para marcar e perguntas para responder), links e instruções da tarefa
 * do projeto — vêm do modelo do projeto (migração 40) e podem ser editados na tarefa.
 */

export type ChecklistRow = {
  id: string;
  task_id: string;
  label: string;
  kind: "item" | "question";
  done: boolean;
  answer: string | null;
  position: number;
};
export type TaskLink = { title: string; url: string };

export const checklistKey = (projectId: string) => ["project-checklists", projectId] as const;

/** Checklists de todas as tarefas do projeto, de uma vez (por tarefa). */
export function useProjectChecklists(projectId: string, taskIds: string[]) {
  const ids = useMemo(() => [...taskIds].sort(), [taskIds]);
  const q = useQuery({
    queryKey: [...checklistKey(projectId), ids.join(",")],
    enabled: ids.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const out: ChecklistRow[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const chunk = ids.slice(i, i + 150);
        let res: any = await (supabase as any)
          .from("task_checklists")
          .select("id, task_id, label, kind, done, answer, position")
          .in("task_id", chunk)
          .order("position");
        // sem a migração 40 não há kind/answer
        if (res.error) res = await (supabase as any).from("task_checklists").select("id, task_id, label, done, position").in("task_id", chunk).order("position");
        for (const r of (res.data ?? []) as any[]) out.push({ kind: "item", answer: null, ...r });
      }
      const map = new Map<string, ChecklistRow[]>();
      for (const r of out) map.set(r.task_id, [...(map.get(r.task_id) ?? []), r]);
      return map;
    },
  });
  return q.data ?? new Map<string, ChecklistRow[]>();
}

/** Resumo para o botão: "3/5" (itens marcados + perguntas respondidas). */
export function checklistProgress(rows: ChecklistRow[]) {
  const ok = rows.filter((r) => (r.kind === "question" ? !!r.answer?.trim() : r.done)).length;
  return { ok, total: rows.length };
}

const normUrl = (u: string) => {
  const t = u.trim();
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
};

export function TaskExtrasPanel({
  projectId,
  taskId,
  description,
  links,
  rows,
  canEdit,
  onLinksSaved,
}: {
  projectId: string;
  taskId: string;
  description?: string | null;
  links: TaskLink[];
  rows: ChecklistRow[];
  canEdit: boolean;
  onLinksSaved?: () => void;
}) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: checklistKey(projectId) });
  const [newLabel, setNewLabel] = useState("");
  const [newKind, setNewKind] = useState<"item" | "question">("item");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = async (r: ChecklistRow, done: boolean) => {
    const { data, error } = await (supabase as any).from("task_checklists").update({ done }).eq("id", r.id).select("id");
    if (error || !data?.length) return toast.error(error?.message ?? "Sem permissão para marcar este item.");
    refresh();
  };
  const answer = async (r: ChecklistRow, text: string) => {
    if ((r.answer ?? "") === text.trim()) return;
    const { data: u } = await supabase.auth.getUser();
    const { data, error } = await (supabase as any)
      .from("task_checklists")
      .update({ answer: text.trim() || null, done: !!text.trim(), answered_by: u.user?.id ?? null, answered_at: text.trim() ? new Date().toISOString() : null })
      .eq("id", r.id)
      .select("id");
    if (error || !data?.length) return toast.error(error?.message ?? "Sem permissão para responder.");
    toast.success("Resposta salva");
    refresh();
  };
  const remove = async (r: ChecklistRow) => {
    const { error } = await (supabase as any).from("task_checklists").delete().eq("id", r.id);
    if (error) return toast.error(error.message);
    refresh();
  };
  const add = async () => {
    const label = newLabel.trim();
    if (!label) return;
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await (supabase as any).from("task_checklists").insert({
      task_id: taskId, owner_id: u.user?.id, label, kind: newKind, done: false, position: rows.length,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    setNewLabel("");
    refresh();
  };
  const saveLinks = async (next: TaskLink[]) => {
    const { data, error } = await (supabase as any).from("tasks").update({ links: next }).eq("id", taskId).select("id");
    if (error || !data?.length) {
      toast.error(/links/.test(error?.message ?? "") ? "Links precisam da migração 40 no banco." : error?.message ?? "Sem permissão para editar esta tarefa.");
      return false;
    }
    onLinksSaved?.();
    return true;
  };
  const addLink = async () => {
    const url = normUrl(linkUrl);
    if (!url) return;
    try { new URL(url); } catch { return toast.error("Link inválido."); }
    if (await saveLinks([...links, { title: linkTitle.trim() || url, url }])) { setLinkTitle(""); setLinkUrl(""); }
  };

  const items = rows.filter((r) => r.kind !== "question");
  const questions = rows.filter((r) => r.kind === "question");

  return (
    <div className="space-y-4 rounded-xl border bg-muted/30 p-3.5 text-sm">
      {description?.trim() && (
        <div>
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Instruções</p>
          <p className="whitespace-pre-wrap leading-relaxed">{description}</p>
        </div>
      )}

      {(items.length > 0 || canEdit) && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground"><ListChecks className="h-3.5 w-3.5" /> Checklist</p>
          {items.length === 0 && <p className="text-xs text-muted-foreground">Nenhum item.</p>}
          <ul className="space-y-1.5">
            {items.map((r) => (
              <li key={r.id} className="group flex items-start gap-2">
                <Checkbox className="mt-0.5" checked={r.done} disabled={!canEdit} onCheckedChange={(v) => toggle(r, v === true)} aria-label={r.label} />
                <span className={`min-w-0 flex-1 ${r.done ? "text-muted-foreground line-through" : ""}`}>{r.label}</span>
                {canEdit && (
                  <button type="button" className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 focus:opacity-100" aria-label={`Remover ${r.label}`} onClick={() => remove(r)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {questions.length > 0 && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground"><HelpCircle className="h-3.5 w-3.5" /> Perguntas</p>
          <ul className="space-y-3">
            {questions.map((r) => <QuestionRow key={r.id} r={r} canEdit={canEdit} onAnswer={answer} onRemove={remove} />)}
          </ul>
        </div>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <select
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as "item" | "question")}
            className="h-9 rounded-md border bg-background px-2 text-xs"
            aria-label="Tipo do novo item"
          >
            <option value="item">Item</option>
            <option value="question">Pergunta</option>
          </select>
          <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder={newKind === "question" ? "Nova pergunta" : "Novo item do checklist"} className="h-9 min-w-[12rem] flex-1 text-sm" />
          <Button size="sm" variant="outline" className="h-9" onClick={add} disabled={busy || !newLabel.trim()}><Plus className="h-3.5 w-3.5" /> Adicionar</Button>
        </div>
      )}

      {(links.length > 0 || canEdit) && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground"><Link2 className="h-3.5 w-3.5" /> Links</p>
          {links.length === 0 && <p className="text-xs text-muted-foreground">Nenhum link.</p>}
          <ul className="space-y-1">
            {links.map((l, i) => (
              <li key={`${l.url}-${i}`} className="group flex items-center gap-2">
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1.5 font-medium text-primary underline-offset-2 hover:underline">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{l.title || l.url}</span>
                </a>
                {canEdit && (
                  <button type="button" className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 focus:opacity-100" aria-label={`Remover link ${l.title}`}
                    onClick={() => saveLinks(links.filter((_, j) => j !== i))}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {canEdit && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Input value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} placeholder="Nome do link (opcional)" className="h-9 min-w-[9rem] flex-1 text-sm" />
              <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addLink()} placeholder="https://…" className="h-9 min-w-[12rem] flex-[2] text-sm" />
              <Button size="sm" variant="outline" className="h-9" onClick={addLink} disabled={!linkUrl.trim()}><Plus className="h-3.5 w-3.5" /> Link</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function QuestionRow({
  r, canEdit, onAnswer, onRemove,
}: { r: ChecklistRow; canEdit: boolean; onAnswer: (r: ChecklistRow, t: string) => void; onRemove: (r: ChecklistRow) => void }) {
  const [text, setText] = useState(r.answer ?? "");
  useEffect(() => setText(r.answer ?? ""), [r.answer]);
  return (
    <li className="group space-y-1">
      <div className="flex items-start gap-2">
        <span className={`min-w-0 flex-1 font-medium ${r.answer?.trim() ? "" : "text-foreground"}`}>{r.label}</span>
        {r.answer?.trim() && <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">respondida</span>}
        {canEdit && (
          <button type="button" className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 focus:opacity-100" aria-label={`Remover ${r.label}`} onClick={() => onRemove(r)}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <Textarea
        value={text}
        disabled={!canEdit}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onAnswer(r, text)}
        placeholder={canEdit ? "Escreva a resposta (salva ao sair do campo)" : "Sem resposta"}
        rows={2}
        className="min-h-[60px] bg-background text-sm"
      />
    </li>
  );
}
