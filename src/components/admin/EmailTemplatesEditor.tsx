import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Copy, KeyRound, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { listEmailTemplates, publishEmailTemplates, saveEmailTemplate } from "@/lib/email/email-templates.functions";
import { buildEmailHtml, DEFAULT_FIELDS, previewHtml, type EmailFields, type EmailKind } from "@/lib/email/core-email";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** Central › Configuração de e-mail: edita e publica os e-mails de autenticação do Supabase. */
export function EmailTemplatesEditor() {
  const list = useServerFn(listEmailTemplates);
  const save = useServerFn(saveEmailTemplate);
  const publish = useServerFn(publishEmailTemplates);
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ["email-templates"], queryFn: () => list() });
  const [kind, setKind] = useState<EmailKind>("confirmation");
  const current = data?.templates.find((t) => t.kind === kind);
  const [f, setF] = useState<EmailFields | null>(null);
  useEffect(() => {
    if (current) setF(current.fields);
  }, [current?.kind, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const html = useMemo(() => (f ? buildEmailHtml(kind, f) : ""), [kind, f]);
  const dirty = !!(f && current && JSON.stringify(f) !== JSON.stringify(current.fields));
  const refresh = () => qc.invalidateQueries({ queryKey: ["email-templates"] });

  const saveM = useMutation({
    mutationFn: (fields: EmailFields | null) => save({ data: { kind, fields } }),
    onSuccess: (_r, fields) => { refresh(); toast.success(fields ? "Modelo salvo" : "Voltou ao modelo padrão do Core"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const pubM = useMutation({
    mutationFn: async (kinds: EmailKind[]) => {
      if (dirty && f) await save({ data: { kind, fields: f } });
      return publish({ data: { kinds } });
    },
    onSuccess: (r) => { refresh(); toast.success(r.published > 1 ? `${r.published} modelos publicados no Supabase` : "Publicado no Supabase"); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <Card className="rounded-2xl p-5 text-sm text-muted-foreground">Carregando os modelos…</Card>;
  if (isError || !data)
    return (
      <Card className="rounded-2xl p-5 text-sm">
        {(error as Error)?.message ?? "Não foi possível carregar os modelos."} <button className="underline" onClick={() => refetch()}>Tentar de novo</button>
      </Card>
    );

  const set = (k: keyof EmailFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => f && setF({ ...f, [k]: e.target.value });

  return (
    <Card className="space-y-5 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Modelos de e-mail</h2>
          <p className="text-sm text-muted-foreground">Os e-mails que o Supabase manda em nome do Core, com a logo e as cores do Core Suite.</p>
        </div>
        {data.token && (
          <Button variant="outline" disabled={pubM.isPending} onClick={() => pubM.mutate(data.templates.map((t) => t.kind))}>
            <Send className="mr-2 h-4 w-4" /> Publicar todos
          </Button>
        )}
      </div>

      {!data.token ? (
        <div className="rounded-xl border border-amber-300 bg-amber-500/10 p-4 text-sm dark:border-amber-800">
          <p className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" /> Falta o token para publicar direto no Supabase</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>No Supabase › SQL Editor, rode a migração 46.</li>
            <li>Crie um token em supabase.com › Account › Access Tokens (“Generate new token”).</li>
            <li>Guarde o token no Vault com o comando que está no fim da migração 46 (você cola o token lá).</li>
          </ol>
          <p className="mt-2 text-muted-foreground">Enquanto isso, edite aqui e use “Copiar HTML” para colar em Authentication › Email Templates.</p>
        </div>
      ) : data.liveError ? (
        <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{data.liveError}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {data.templates.map((t) => (
          <button
            key={t.kind}
            type="button"
            onClick={() => setKind(t.kind)}
            aria-pressed={kind === t.kind}
            className={cn("rounded-xl border px-3 py-2 text-left text-sm", kind === t.kind ? "border-primary bg-primary/10" : "hover:bg-muted")}
          >
            <span className="font-medium">{t.label}</span>
            <span className="block text-[11px] text-muted-foreground">
              {t.published === true ? "✓ publicado no Supabase" : t.published === false ? "não publicado" : t.custom ? "editado" : "padrão do Core"}
            </span>
          </button>
        ))}
      </div>

      {f && current && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{current.when} Use <code>{"{{nome}}"}</code> e <code>{"{{empresa}}"}</code> para o nome da pessoa e da empresa.</p>
            <Field label="Assunto"><Input value={f.subject} onChange={set("subject")} /></Field>
            <Field label="Texto pequeno acima do título"><Input value={f.eyebrow} onChange={set("eyebrow")} /></Field>
            <Field label="Título"><Input value={f.title} onChange={set("title")} /></Field>
            <Field label="Texto (linha em branco separa os parágrafos)"><Textarea rows={5} value={f.body} onChange={set("body")} /></Field>
            <Field label="Texto do botão"><Input value={f.button} onChange={set("button")} /></Field>
            <Field label="Passos “Por onde começar” (um por linha; “Título — explicação”; vazio = sem o bloco)"><Textarea rows={4} value={f.steps} onChange={set("steps")} /></Field>
            <Field label="Aviso no fim"><Input value={f.note} onChange={set("note")} /></Field>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button disabled={!dirty || saveM.isPending} onClick={() => saveM.mutate(f)}>Salvar</Button>
              {data.token && (
                <Button variant="secondary" disabled={pubM.isPending} onClick={() => pubM.mutate([kind])}>
                  <Send className="mr-2 h-4 w-4" /> {dirty ? "Salvar e publicar" : "Publicar no Supabase"}
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => navigator.clipboard.writeText(html).then(() => toast.success("HTML copiado"))}
              >
                <Copy className="mr-2 h-4 w-4" /> Copiar HTML
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setF(DEFAULT_FIELDS[kind]);
                  if (current.custom) saveM.mutate(null);
                }}
              >
                <RotateCcw className="mr-2 h-4 w-4" /> Padrão do Core
              </Button>
            </div>
            {current.published === true && !dirty && (
              <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Este é o modelo que o Supabase está usando.</p>
            )}
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold text-muted-foreground">Prévia · Assunto: {f.subject}</p>
            <iframe title="Prévia do e-mail" sandbox="" srcDoc={previewHtml(html)} className="h-[640px] w-full rounded-xl border bg-white" />
          </div>
        </div>
      )}
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
