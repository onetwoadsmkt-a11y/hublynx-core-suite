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
