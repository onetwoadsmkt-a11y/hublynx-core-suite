import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Mail, XCircle } from "lucide-react";
import { testSignupMail } from "@/lib/signup/signup-mail.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Central › Visão geral: testa o e-mail do cadastro da landing (contato@coresuitecrm.com.br). */
export function SignupMailTest() {
  const fn = useServerFn(testSignupMail);
  const [to, setTo] = useState("");
  const m = useMutation({ mutationFn: () => fn({ data: { to } }) });
  const r = m.data;
  return (
    <Card className="rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <Mail className="h-4 w-4 text-muted-foreground" />
        <p className="text-sm font-medium">E-mail do cadastro · contato@coresuitecrm.com.br</p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Manda um teste pelo mesmo caminho do cadastro da landing e mostra o que o servidor de e-mail respondeu.
      </p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Input type="email" required placeholder="Para (seu e-mail)" value={to} onChange={(e) => setTo(e.target.value)} className="min-w-[220px] flex-1" aria-label="Enviar o teste para" />
        <Button type="submit" disabled={m.isPending || !to.includes("@")}>{m.isPending ? "Enviando…" : "Enviar teste"}</Button>
      </form>
      {m.isError && <p className="mt-3 text-sm text-destructive">{(m.error as Error).message}</p>}
      {r && (
        <div className="mt-3 space-y-2 text-sm">
          <p className={r.sent ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold text-destructive"}>
            {r.sent ? "Enviado. Confira a caixa de entrada (e o spam) do destinatário." : "Não enviou. Veja abaixo o motivo de cada tentativa."}
          </p>
          <ul className="space-y-1.5">
            {r.attempts.map((a, i) => (
              <li key={i} className="flex gap-2 rounded-lg bg-muted/50 p-2">
                {a.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />}
                <span>
                  <strong>{a.via}</strong>
                  {a.port ? ` · ${a.host}:${a.port} ${a.security.toUpperCase()}` : ""}
                  {a.error ? <span className="block text-muted-foreground">{a.error}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
