import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Central › Visão geral: testa o envio do e-mail do cadastro (contato@coresuitecrm.com.br)
 * pelo mesmo caminho do cadastro da landing e devolve cada tentativa com o erro do servidor.
 * Só a administração da plataforma.
 */
export const testSignupMail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ to: z.string().trim().email().max(160) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", context.userId).maybeSingle();
    if (!pa) throw new Error("Acesso restrito à administração da plataforma.");
    const { sendAsSignupMailbox } = await import("./landing.server");
    const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date());
    const r = await sendAsSignupMailbox(admin, {
      to: data.to,
      subject: "Teste do e-mail de cadastro · Core Suite CRM",
      text: `Este é um teste do envio de contato@coresuitecrm.com.br pelo Core (${when}). Se chegou, o e-mail de confirmação do cadastro está funcionando.`,
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#071A3D"><p><strong>Teste do e-mail de cadastro</strong></p><p>Enviado por contato@coresuitecrm.com.br pelo Core (${when}).</p><p>Se chegou, o e-mail de confirmação do cadastro da landing está funcionando.</p></div>`,
    });
    return { sent: r.sent, attempts: r.attempts, secretConfigured: !!process.env["SIGNUP_SMTP_PASSWORD"] };
  });

/** Central › Configuração de e-mail: onde está a senha da caixa contato@ (sem mostrar a senha). */
export const getSignupMailStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", context.userId).maybeSingle();
    if (!pa) throw new Error("Acesso restrito à administração da plataforma.");
    const { data: accounts } = await admin
      .from("mail_accounts")
      .select("smtp_host, smtp_port, smtp_security, updated_at")
      .eq("provider", "imap_smtp")
      .ilike("email", "contato@coresuitecrm.com.br")
      .order("updated_at", { ascending: false })
      .limit(1);
    const acc = ((accounts ?? []) as any[])[0] ?? null;
    const { vaultSmtpPassword } = await import("./landing.server");
    const inVault = !!(await vaultSmtpPassword(admin));
    return {
      from: "contato@coresuitecrm.com.br",
      vault: inVault,
      secret: {
        configured: !!process.env["SIGNUP_SMTP_PASSWORD"],
        host: process.env["SIGNUP_SMTP_HOST"] || "smtp.hostinger.com",
        port: Number(process.env["SIGNUP_SMTP_PORT"] || 465),
      },
      mailbox: acc ? { host: acc.smtp_host as string, port: Number(acc.smtp_port), security: acc.smtp_security as string, updatedAt: acc.updated_at as string } : null,
    };
  });
