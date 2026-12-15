import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, XCircle } from "lucide-react";
import { getSignupMailStatus } from "@/lib/signup/signup-mail.functions";
import { SignupMailTest } from "@/components/admin/SignupMailTest";
import { dateTimeBR } from "@/components/admin/subscriber-ui";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/admin/email")({
  head: () => ({ meta: [{ title: "Configuração de e-mail — Central Administrativa" }] }),
  component: EmailPage,
});

function EmailPage() {
  const fn = useServerFn(getSignupMailStatus);
  const { data, isLoading, isError, error } = useQuery({ queryKey: ["signup-mail-status"], queryFn: () => fn() });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Configuração de e-mail</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Caixa que envia o e-mail de confirmação do cadastro feito pela landing coresuitecrm.com.br.
        </p>
      </div>

      <Card className="rounded-2xl p-5">
        <p className="text-sm text-muted-foreground">Remetente</p>
        <p className="text-lg font-semibold">Core Suite CRM · contato@coresuitecrm.com.br</p>
        <p className="mt-1 text-xs text-muted-foreground">Servidor da Hostinger (smtp.hostinger.com). O Core nunca envia o cadastro por outra caixa.</p>

        {isLoading ? (
          <p className="mt-4 text-sm text-muted-foreground">Verificando…</p>
        ) : isError || !data ? (
          <p className="mt-4 text-sm text-destructive">{(error as Error)?.message ?? "Não foi possível verificar."}</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Status
              ok={data.vault}
              title="Senha no Vault do Supabase"
              text={data.vault ? "Cadastrada (criptografada no Supabase)" : "Não cadastrada"}
            />
            <Status
              ok={data.secret.configured}
              title="Senha no servidor (segredo)"
              text={data.secret.configured ? `SIGNUP_SMTP_PASSWORD configurado · ${data.secret.host}:${data.secret.port}` : "SIGNUP_SMTP_PASSWORD não configurado"}
            />
            <Status
              ok={!!data.mailbox}
              title="Caixa salva no Core"
              text={data.mailbox ? `${data.mailbox.host}:${data.mailbox.port} ${data.mailbox.security.toUpperCase()} · salva em ${dateTimeBR(data.mailbox.updatedAt)}` : "Nenhuma caixa contato@ conectada"}
            />
          </div>
        )}
        {data && !data.vault && !data.secret.configured && !data.mailbox && (
          <p className="mt-3 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
            Sem senha nenhuma o cadastro da landing não envia o e-mail. Configure uma das duas formas abaixo.
          </p>
        )}
      </Card>

      <SignupMailTest />

      <Card className="rounded-2xl p-5 text-sm">
        <h2 className="font-semibold">Como configurar a senha</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground">
          <li>
            <strong className="text-foreground">Vault do Supabase (recomendado):</strong> no Supabase, abra SQL Editor, rode a migração 45 e depois, numa consulta nova,
            {" "}<code className="rounded bg-muted px-1">select vault.create_secret(&#39;SENHA&#39;, &#39;signup_smtp_password&#39;, &#39;Senha da caixa contato@&#39;);</code>{" "}
            trocando SENHA pela senha da caixa contato@coresuitecrm.com.br da Hostinger. Não precisa publicar de novo.
          </li>
          <li>
            <strong className="text-foreground">Ou a caixa no Core:</strong> em modo suporte na empresa Hublynx, Configurações › Integrações › E-mail (IMAP/SMTP), conecte contato@coresuitecrm.com.br com smtp.hostinger.com, porta 465 SSL.
          </li>
          <li>Volte aqui e use “Enviar teste”. O resultado mostra o que o servidor respondeu em cada tentativa (porta 465 e, se a conexão falhar, 587).</li>
        </ol>
      </Card>
    </div>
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
