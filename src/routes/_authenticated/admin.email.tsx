import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Copy, XCircle } from "lucide-react";
import { toast } from "sonner";
import { getSignupMailStatus, setSignupMailMode } from "@/lib/signup/signup-mail.functions";
import { SignupMailTest } from "@/components/admin/SignupMailTest";
import { dateTimeBR } from "@/components/admin/subscriber-ui";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/email")({
  head: () => ({ meta: [{ title: "Configuração de e-mail — Central Administrativa" }] }),
  component: EmailPage,
});

const ACCESS = "https://acesso.coresuitecrm.com.br";

const CONFIRM_SUBJECT = "Confirme seu e-mail · Core Suite CRM";
const CONFIRM_HTML = `<div style="font-family:Arial,Helvetica,sans-serif;background:#F6F8F7;padding:24px">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
    <div style="background:#071A3D;color:#ffffff;padding:22px 28px;font-size:20px;font-weight:bold">Core Suite CRM</div>
    <div style="padding:28px;color:#071A3D;font-size:15px;line-height:1.6">
      <p style="margin:0 0 12px"><strong>Seu teste grátis de 14 dias está pronto.</strong></p>
      <p style="margin:0 0 20px">Confirme seu e-mail para entrar no Core com a senha que você criou.</p>
      <p style="margin:0 0 24px"><a href="${ACCESS}/auth/callback?token_hash={{ .TokenHash }}&type=signup" style="background:#00D084;color:#071A3D;text-decoration:none;font-weight:bold;padding:14px 22px;border-radius:10px;display:inline-block">Confirmar e entrar</a></p>
      <p style="margin:0;color:#5B6B84;font-size:13px">Se você não pediu este cadastro, ignore este e-mail.</p>
    </div>
  </div>
</div>`;
const MAGIC_SUBJECT = "Seu link de acesso · Core Suite CRM";
const MAGIC_HTML = `<div style="font-family:Arial,Helvetica,sans-serif;padding:24px;color:#071A3D">
  <p><strong>Core Suite CRM</strong></p>
  <p>Use o botão abaixo para entrar no Core.</p>
  <p><a href="${ACCESS}/auth/callback?token_hash={{ .TokenHash }}&type=magiclink" style="background:#00D084;color:#071A3D;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px;display:inline-block">Entrar no Core</a></p>
</div>`;

function EmailPage() {
  const fn = useServerFn(getSignupMailStatus);
  const setMode = useServerFn(setSignupMailMode);
  const qc = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({ queryKey: ["signup-mail-status"], queryFn: () => fn() });
  const m = useMutation({
    mutationFn: (mode: "supabase" | "smtp") => setMode({ data: { mode } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["signup-mail-status"] });
      toast.success("Forma de envio salva");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const mode = data?.mode ?? "smtp";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Configuração de e-mail</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          E-mail de confirmação do cadastro feito pela landing coresuitecrm.com.br. Remetente: <strong>Core Suite CRM · contato@coresuitecrm.com.br</strong>.
        </p>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Verificando…</p>
      ) : isError || !data ? (
        <p className="text-sm text-destructive">{(error as Error)?.message ?? "Não foi possível verificar."}</p>
      ) : (
        <Card className="rounded-2xl p-5">
          <h2 className="font-semibold">Quem envia o e-mail</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <ModeCard
              on={mode === "supabase"}
              title="Supabase envia (recomendado)"
              text="O Supabase manda pelo SMTP da Hostinger, como contato@. Funciona mesmo quando a hospedagem do Core não deixa conectar no SMTP."
              onPick={() => m.mutate("supabase")}
              busy={m.isPending}
            />
            <ModeCard
              on={mode === "smtp"}
              title="Core envia direto (SMTP)"
              text="O Core conecta em smtp.hostinger.com com a senha do Vault. Na hospedagem atual a conexão é recusada (Stream was cancelled)."
              onPick={() => m.mutate("smtp")}
              busy={m.isPending}
            />
          </div>
          {mode === "smtp" && (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Status ok={data.vault} title="Senha no Vault do Supabase" text={data.vault ? "Cadastrada" : "Não cadastrada"} />
              <Status ok={data.secret.configured} title="Segredo no servidor" text={data.secret.configured ? "SIGNUP_SMTP_PASSWORD configurado" : "Não configurado"} />
              <Status ok={!!data.mailbox} title="Caixa salva no Core" text={data.mailbox ? `${data.mailbox.host}:${data.mailbox.port} · ${dateTimeBR(data.mailbox.updatedAt)}` : "Nenhuma"} />
            </div>
          )}
        </Card>
      )}

      {mode === "supabase" && (
        <Card className="space-y-4 rounded-2xl p-5 text-sm">
          <h2 className="font-semibold">Configurar no Supabase (uma vez)</h2>
          <Step n="1" title="SMTP da Hostinger">
            No painel do Supabase: <strong>Authentication › Emails › SMTP Settings</strong>, ligue <em>Enable custom SMTP</em> e preencha:
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              <Li k="Sender email" v="contato@coresuitecrm.com.br" />
              <Li k="Sender name" v="Core Suite CRM" />
              <Li k="Host" v="smtp.hostinger.com" />
              <Li k="Port" v="465" />
              <Li k="Username" v="contato@coresuitecrm.com.br" />
              <Li k="Password" v="a senha da caixa (você digita lá)" />
            </ul>
          </Step>
          <Step n="2" title="Limite de envio">
            Em <strong>Authentication › Rate Limits</strong>, ajuste o limite de e-mails por hora para pelo menos 30.
          </Step>
          <Step n="3" title="Modelo “Confirm signup”">
            Em <strong>Authentication › Emails › Templates › Confirm signup</strong>, troque o assunto e o conteúdo pelos abaixo e salve.
            <CopyBlock label="Assunto" text={CONFIRM_SUBJECT} />
            <CopyBlock label="Conteúdo (HTML)" text={CONFIRM_HTML} />
          </Step>
          <Step n="4" title="Modelo “Magic Link” (usado no teste)">
            <CopyBlock label="Assunto" text={MAGIC_SUBJECT} />
            <CopyBlock label="Conteúdo (HTML)" text={MAGIC_HTML} />
          </Step>
          <Step n="5" title="Testar">
            Use “Enviar teste” abaixo com um e-mail que <strong>já tem conta</strong> no Core (ele recebe o link de acesso pelo mesmo SMTP). Depois faça um cadastro de verdade pela landing com um e-mail novo.
          </Step>
        </Card>
      )}

      <SignupMailTest />
    </div>
  );
}

function ModeCard({ on, title, text, onPick, busy }: { on: boolean; title: string; text: string; onPick: () => void; busy: boolean }) {
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={busy || on}
      aria-pressed={on}
      className={cn("rounded-xl border p-4 text-left transition", on ? "border-primary ring-2 ring-primary/30" : "hover:bg-muted/50")}
    >
      <p className="flex items-center gap-2 font-semibold">{on && <CheckCircle2 className="h-4 w-4 text-primary" />}{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{text}</p>
      {!on && <p className="mt-2 text-xs font-semibold underline">Usar esta forma</p>}
    </button>
  );
}

function Status({ ok, title, text }: { ok: boolean; title: string; text: string }) {
  return (
    <div className="flex gap-2.5 rounded-xl border p-3">
      {ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />}
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{n}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <div className="mt-1 text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

function Li({ k, v }: { k: string; v: string }) {
  return (
    <li className="rounded-lg bg-muted/50 px-3 py-1.5">
      <span className="text-xs">{k}</span>
      <span className="block font-medium text-foreground">{v}</span>
    </li>
  );
}

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground">{label}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs underline"
          onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
        >
          <Copy className="h-3 w-3" /> {done ? "Copiado" : "Copiar"}
        </button>
      </div>
      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-[11px] text-foreground">{text}</pre>
    </div>
  );
}
