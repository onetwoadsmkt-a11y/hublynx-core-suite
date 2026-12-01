import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ExternalLink, FileText, HelpCircle, Link2, ListChecks, Loader2, Paperclip, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ACCEPT_ATTACHMENTS, MAX_ATTACHMENT_MB } from "@/lib/projects/attachments.functions";
import { templateTaskFileUrl, uploadTemplateTaskFile, type TemplateFile } from "@/lib/projects/template-files.functions";

export type TemplateExtras = {
  description: string;
  checklist: Array<{ label: string; kind: "item" | "question" }>;
  links: Array<{ title: string; url: string }>;
  attachments: TemplateFile[];
};

export const emptyExtras = (): TemplateExtras => ({ description: "", checklist: [], links: [], attachments: [] });

export function extrasCount(x: Partial<TemplateExtras>) {
  return (x.checklist?.length ?? 0) + (x.links?.length ?? 0) + (x.attachments?.length ?? 0) + (x.description?.trim() ? 1 : 0);
}

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const normUrl = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);

/**
 * Detalhes da tarefa padrão do modelo: instruções, checklist (itens ou perguntas),
 * links e arquivos. Tudo é copiado para a tarefa do projeto quando o modelo é aplicado.
 * As mudanças ficam no modelo em edição; só são gravadas em "Salvar modelo".
 */
export function TemplateTaskExtrasDialog({
  open, onOpenChange, taskTitle, organizationId, value, onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  taskTitle: string;
  organizationId: string;
  value: TemplateExtras;
  onSave: (v: TemplateExtras) => void;
}) {
  const [x, setX] = useState<TemplateExtras>(value);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<"item" | "question">("item");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadFn = useServerFn(uploadTemplateTaskFile);
  const urlFn = useServerFn(templateTaskFileUrl);

  // recarrega só quando a janela abre (não a cada nova renderização do modelo)
  useEffect(() => {
    if (open) { setX(value); setLabel(""); setLinkTitle(""); setLinkUrl(""); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const addItem = () => {
    const l = label.trim();
    if (!l) return;
    setX((v) => ({ ...v, checklist: [...v.checklist, { label: l, kind }] }));
    setLabel("");
  };
  const moveItem = (i: number, dir: -1 | 1) =>
    setX((v) => {
      const list = [...v.checklist];
      const j = i + dir;
      if (j < 0 || j >= list.length) return v;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...v, checklist: list };
    });
  const addLink = () => {
    if (!linkUrl.trim()) return;
    const url = normUrl(linkUrl);
    try { new URL(url); } catch { return toast.error("Link inválido."); }
    setX((v) => ({ ...v, links: [...v.links, { title: linkTitle.trim() || url, url }] }));
    setLinkTitle(""); setLinkUrl("");
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const f of Array.from(files)) {
        if (f.size > MAX_ATTACHMENT_MB * 1024 * 1024) { toast.error(`${f.name}: máximo ${MAX_ATTACHMENT_MB} MB.`); continue; }
        const fd = new FormData();
        fd.set("organizationId", organizationId);
        fd.set("file", f);
        try {
          const saved = await uploadFn({ data: fd });
          setX((v) => ({ ...v, attachments: [...v.attachments, saved] }));
        } catch (e) {
          toast.error(`${f.name}: ${(e as Error).message}`);
        }
      }
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const openFile = async (f: TemplateFile) => {
    try {
      const { url } = await urlFn({ data: { organizationId, path: f.path, name: f.name } });
      window.open(url, "_blank", "noopener");
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Detalhes da tarefa padrão</DialogTitle>
          <DialogDescription className="truncate">{taskTitle || "Tarefa sem título"} — vai para cada projeto criado com este modelo.</DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <section className="space-y-1.5">
            <Label className="flex items-center gap-1.5"><FileText className="h-4 w-4" /> Instruções</Label>
            <Textarea value={x.description} onChange={(e) => setX((v) => ({ ...v, description: e.target.value }))} rows={3} maxLength={1000}
              placeholder="Como executar a tarefa, o que entregar, cuidados…" />
          </section>

          <section className="space-y-2">
            <Label className="flex items-center gap-1.5"><ListChecks className="h-4 w-4" /> Checklist e perguntas</Label>
            <p className="text-xs text-muted-foreground">Itens viram caixas para marcar; perguntas ganham um campo de resposta na tarefa do projeto.</p>
            {x.checklist.length > 0 && (
              <ul className="divide-y rounded-xl border">
                {x.checklist.map((c, i) => (
                  <li key={i} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${c.kind === "question" ? "bg-violet-100 text-violet-800" : "bg-muted text-muted-foreground"}`}>
                      {c.kind === "question" ? <><HelpCircle className="h-3 w-3" /> Pergunta</> : <><ListChecks className="h-3 w-3" /> Item</>}
                    </span>
                    <Input value={c.label} className="h-8 flex-1 border-transparent px-1 shadow-none focus-visible:border-input"
                      onChange={(e) => setX((v) => ({ ...v, checklist: v.checklist.map((k, j) => (j === i ? { ...k, label: e.target.value } : k)) }))} />
                    <button type="button" className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30" disabled={i === 0} onClick={() => moveItem(i, -1)} aria-label="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30" disabled={i === x.checklist.length - 1} onClick={() => moveItem(i, 1)} aria-label="Descer"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={() => setX((v) => ({ ...v, checklist: v.checklist.filter((_, j) => j !== i) }))} aria-label="Remover"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-xs">
                {([["item", "Item"], ["question", "Pergunta"]] as const).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setKind(k)}
                    className={`rounded-md px-2.5 py-1 font-semibold ${kind === k ? "bg-background shadow-sm" : "text-muted-foreground"}`}>{l}</button>
                ))}
              </div>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItem(); } }}
                placeholder={kind === "question" ? "Ex.: Qual a metragem da loja?" : "Ex.: Enviar contrato assinado"} className="h-9 min-w-[14rem] flex-1" maxLength={300} />
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={addItem} disabled={!label.trim()}><Plus className="h-3.5 w-3.5" /> Adicionar</Button>
            </div>
          </section>

          <section className="space-y-2">
            <Label className="flex items-center gap-1.5"><Link2 className="h-4 w-4" /> Links</Label>
            {x.links.length > 0 && (
              <ul className="space-y-1">
                {x.links.map((l, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm">
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-primary hover:underline">
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{l.title}</span>
                    </a>
                    <button type="button" className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={() => setX((v) => ({ ...v, links: v.links.filter((_, j) => j !== i) }))} aria-label="Remover link"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Input value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} placeholder="Nome (ex.: Manual da marca)" className="h-9 min-w-[10rem] flex-1" maxLength={120} />
              <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } }} placeholder="https://…" className="h-9 min-w-[14rem] flex-[2]" />
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={addLink} disabled={!linkUrl.trim()}><Plus className="h-3.5 w-3.5" /> Link</Button>
            </div>
          </section>

          <section className="space-y-2">
            <Label className="flex items-center gap-1.5"><Paperclip className="h-4 w-4" /> Arquivos</Label>
            <p className="text-xs text-muted-foreground">PDF, imagem, Excel, Word ou CSV, até {MAX_ATTACHMENT_MB} MB. Cada projeto recebe uma cópia nos arquivos da tarefa.</p>
            {x.attachments.length > 0 && (
              <ul className="divide-y rounded-xl border">
                {x.attachments.map((f, i) => (
                  <li key={f.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <button type="button" className="min-w-0 flex-1 truncate text-left font-medium text-primary hover:underline" onClick={() => openFile(f)}>{f.name}</button>
                    <span className="shrink-0 text-xs text-muted-foreground">{kb(f.size)}</span>
                    <button type="button" className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={() => setX((v) => ({ ...v, attachments: v.attachments.filter((_, j) => j !== i) }))} aria-label="Remover arquivo"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            <input ref={fileRef} type="file" multiple accept={ACCEPT_ATTACHMENTS} className="hidden" onChange={(e) => upload(e.target.files)} />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} Anexar arquivo
            </Button>
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={() => { onSave({ ...x, checklist: x.checklist.filter((c) => c.label.trim()) }); onOpenChange(false); }} disabled={uploading}>
            Aplicar na tarefa
          </Button>
        </DialogFooter>
        <p className="-mt-2 text-right text-[11px] text-muted-foreground">Depois clique em “Salvar modelo” para gravar.</p>
      </DialogContent>
    </Dialog>
  );
}
