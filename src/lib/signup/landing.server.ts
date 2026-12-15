// Server-only — cadastro vindo da landing page (coresuitecrm.com.br).
//
// Fluxo: canal de aquisição → landing → cadastro (conta + empresa de teste de 14 dias)
// → e-mail de contato@coresuitecrm.com.br com o link de verificação → a pessoa clica,
// o e-mail fica confirmado e ela entra logada no Core (acesso.coresuitecrm.com.br)
// → lead no CRM da Hublynx.
//
// A conta nasce NÃO confirmada: só entra quem abriu o link do e-mail. Cadastrar de novo
// com o mesmo e-mail ainda não confirmado reenvia o link (com a senha nova).

import { CORE_ORIGIN } from "@/lib/core-origin";

type Admin = { from: (t: string) => any; auth: any; rpc?: any };

export const HUBLYNX_ORG_ID = "2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f";
export const LANDING_SOURCE = "Landing Core Suite";
/** Endereço do Core para quem vem da landing (cai para o do Core enquanto o domínio não responde). */
export const ACCESS_ORIGIN = "https://acesso.coresuitecrm.com.br";
/** Remetente dos e-mails do cadastro (SMTP da Hostinger, senha em segredo do servidor). */
export const SIGNUP_FROM = "contato@coresuitecrm.com.br";
export const SIGNUP_FROM_NAME = "Core Suite CRM";

export type LandingInput = {
  nome: string;
  empresa: string;
  email: string;
  telefone: string;
  senha: string;
  equipe?: string | null;
  interesse?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  landing_url?: string | null;
  referrer?: string | null;
};

export class SignupError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// endereço de acesso: acesso.coresuitecrm.com.br quando já responde pelo Core
let accessCache: { origin: string; at: number } | null = null;
export async function accessOrigin(): Promise<string> {
  if (accessCache && Date.now() - accessCache.at < 10 * 60_000) return accessCache.origin;
  let origin = CORE_ORIGIN;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3000);
    const res = await fetch(`${ACCESS_ORIGIN}/api/public/forms-host`, { signal: ctl.signal });
    clearTimeout(t);
    const j = (await res.json().catch(() => null)) as { app?: string } | null;
    if (res.ok && j?.app === "core-suite") origin = ACCESS_ORIGIN;
  } catch {
    /* domínio ainda não ligado: usa o endereço do Core */
  }
  accessCache = { origin, at: Date.now() };
  return origin;
}

async function hublynxOrg(admin: Admin): Promise<{ id: string; ownerId: string | null }> {
  const { data } = await admin
    .from("organizations")
    .select("id, legacy_owner_id")
    .or(`slug.eq.hublynx,id.eq.${HUBLYNX_ORG_ID}`)
    .limit(1)
    .maybeSingle();
  if (!data?.id) throw new SignupError("Cadastro indisponível no momento. Fale com a Hublynx.", 503);
  return { id: data.id as string, ownerId: (data.legacy_owner_id as string | null) ?? null };
}

async function findUserByEmail(admin: Admin, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    const users = (data?.users ?? []) as any[];
    const hit = users.find((u) => (u.email ?? "").toLowerCase() === email);
    if (hit) return hit;
    if (users.length < 1000) return null;
  }
  return null;
}

/** 1) conta (não confirmada) + empresa de teste. */
export async function createLandingAccount(
  admin: Admin,
  d: LandingInput,
): Promise<{ userId: string; organizationId: string; createdNow: boolean }> {
  const meta = {
    full_name: d.nome,
    company_name: d.empresa,
    phone: d.telefone,
    team_size: d.equipe ?? null,
    signup_source: "landing",
  };
  let userId: string;
  let createdNow = false;

  const created = await admin.auth.admin.createUser({
    email: d.email,
    password: d.senha,
    email_confirm: false,
    user_metadata: meta,
  });
  if (!created.error && created.data?.user) {
    userId = created.data.user.id as string;
    createdNow = true;
  } else {
    const msg = String(created.error?.message ?? "");
    if (!/already|registered|exists/i.test(msg)) {
      throw new SignupError("Não foi possível criar a conta agora. Tente de novo em instantes.", 500);
    }
    const existing = await findUserByEmail(admin, d.email);
    if (!existing) throw new SignupError("Não foi possível criar a conta agora. Tente de novo em instantes.", 500);
    if (existing.email_confirmed_at) {
      throw new SignupError("Este e-mail já tem conta no Core Suite. Use “Entrar” ou “Esqueceu a senha?”.", 409);
    }
    // ainda não confirmou: atualiza a senha e reenvia o link
    const upd = await admin.auth.admin.updateUserById(existing.id, {
      password: d.senha,
      user_metadata: { ...(existing.user_metadata ?? {}), ...meta },
    });
    if (upd.error) throw new SignupError("Não foi possível reenviar o acesso agora.", 500);
    userId = existing.id as string;
  }

  try {
    const { ensureSelfServiceWorkspace } = await import("@/lib/org/self-service.server");
    const ws = await ensureSelfServiceWorkspace(admin, userId, { companyName: d.empresa });
    if (!ws.organizationId) throw new Error("sem empresa de teste");
    // o gatilho do banco usa o nome da pessoa: a empresa fica com o nome informado
    await admin
      .from("organizations")
      .update({ name: d.empresa })
      .eq("legacy_owner_id", userId)
      .eq("status", "trial");
    return { userId, organizationId: ws.organizationId, createdNow };
  } catch (e) {
    if (createdNow) await undoAccount(admin, userId);
    console.error("landing signup: workspace failed", (e as Error).message);
    throw new SignupError("Não foi possível liberar o teste agora. Tente de novo em instantes.", 500);
  }
}

export async function undoAccount(admin: Admin, userId: string) {
  await admin.from("organizations").delete().eq("legacy_owner_id", userId).eq("status", "trial");
  await admin.auth.admin.deleteUser(userId);
}

/** 2) link de verificação: confirma o e-mail e já entra logado (conferido pelo próprio Core). */
export async function verificationLink(admin: Admin, email: string, origin: string): Promise<string> {
  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: `${origin}/auth/callback` },
  });
  const hashed = data?.properties?.hashed_token as string | undefined;
  if (error || !hashed) throw new SignupError("Não foi possível gerar o link de acesso. Tente de novo.", 500);
  // conta ainda não confirmada: o Supabase gera um token de CONFIRMAÇÃO (signup), não de magic
  // link — o tipo certo vem em verification_type e precisa ir junto para o verifyOtp aceitar
  const type = String(data?.properties?.verification_type ?? "magiclink");
  return `${origin}/auth/callback?token_hash=${encodeURIComponent(hashed)}&type=${encodeURIComponent(type)}`;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function verificationMail(d: LandingInput, link: string, origin: string) {
  const first = d.nome.split(/\s+/)[0] || "tudo bem";
  const subject = "Seu acesso ao Core Suite CRM: confirme seu e-mail";
  const text = `Olá, ${first}!

Sua conta no Core Suite CRM foi criada e o teste grátis de 14 dias já está reservado para a ${d.empresa}.

Confirme seu e-mail e entre no sistema por este link:
${link}

O link vale por pouco tempo e só pode ser usado uma vez. Depois, entre sempre em ${origin} com o e-mail ${d.email} e a senha que você criou.

Se você não fez este cadastro, ignore este e-mail.

Core Suite CRM
WhatsApp (12) 98261-8659 · ${SIGNUP_FROM}`;
  const html = `<!doctype html><html><body style="margin:0;background:#F3F6F5;font-family:Arial,Helvetica,sans-serif;color:#071A3D">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#071A3D;color:#ffffff;padding:20px 28px;font-size:18px;font-weight:bold;letter-spacing:3px">CORE <span style="font-weight:normal">SUITE</span></td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 12px;font-size:17px;font-weight:bold">Olá, ${esc(first)}!</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.55">Sua conta no Core Suite CRM foi criada e o teste grátis de <strong>14 dias</strong> já está reservado para a <strong>${esc(d.empresa)}</strong>. Confirme seu e-mail para entrar:</p>
<p style="margin:0 0 22px"><a href="${esc(link)}" style="display:inline-block;background:#00D084;color:#071A3D;text-decoration:none;padding:14px 26px;border-radius:10px;font-weight:bold;font-size:15px">Confirmar e acessar o Core</a></p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#F3F6F5;border-radius:10px;width:100%"><tr><td style="padding:14px 16px;font-size:14px;line-height:1.7">
Depois, entre sempre em <a href="${esc(origin)}/auth" style="color:#071A3D;font-weight:bold">${esc(origin.replace(/^https:\/\//, ""))}</a><br>
E-mail: <strong>${esc(d.email)}</strong><br>Senha: a que você criou no cadastro
</td></tr></table>
<p style="margin:0 0 6px;font-size:13px;color:#4A5874">O link vale por pouco tempo e só pode ser usado uma vez. Se ele vencer, faça o cadastro de novo com o mesmo e-mail que enviamos outro.</p>
<p style="margin:0;font-size:13px;color:#4A5874">Se você não fez este cadastro, ignore este e-mail.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #DDE5E2;font-size:12px;color:#4A5874">Core Suite CRM · WhatsApp (12) 98261-8659 · ${SIGNUP_FROM}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export type MailAttempt = { via: string; host: string; port: number; security: string; ok: boolean; error?: string };

/**
 * Envia SOMENTE como "Core Suite CRM" <contato@coresuitecrm.com.br>, pelo SMTP da Hostinger.
 * Ordem: segredo SIGNUP_SMTP_PASSWORD (porta configurada; se falhar na conexão, tenta a outra:
 * 465 SSL ↔ 587 STARTTLS) e depois a caixa contato@ salva no Core (Integrações → E-mail
 * IMAP/SMTP), também com a porta alternativa. Nunca usa outra caixa. Devolve cada tentativa
 * (sem senha) para diagnóstico na Central.
 */
export async function sendAsSignupMailbox(
  admin: Admin,
  out: { to: string; toName?: string | null; subject: string; text: string; html: string },
) {
  const { sendSmtpMail } = await import("@/server/mailSend.server");
  const attempts: MailAttempt[] = [];
  type Cfg = { email: string; smtp_host: string; smtp_port: number; smtp_security: "ssl" | "starttls"; smtp_username: string; smtp_auth: boolean };
  const alt = (c: Cfg): Cfg | null =>
    c.smtp_port === 465 ? { ...c, smtp_port: 587, smtp_security: "starttls" } : c.smtp_port === 587 ? { ...c, smtp_port: 465, smtp_security: "ssl" } : null;
  // erro de senha/remetente não melhora trocando a porta; conexão/TLS sim
  const portIssue = (msg: string) => !/autenticar|usuário e senha|remetente|destinatário|535|550|553|554/i.test(msg);

  const tryCfg = async (via: string, cfg: Cfg, pass: string) => {
    for (const c of [cfg, alt(cfg)].filter(Boolean) as Cfg[]) {
      try {
        await sendSmtpMail(c as never, pass, { ...out, replyTo: SIGNUP_FROM }, SIGNUP_FROM_NAME);
        attempts.push({ via, host: c.smtp_host, port: c.smtp_port, security: c.smtp_security, ok: true });
        return true;
      } catch (e) {
        const msg = (e as Error).message;
        attempts.push({ via, host: c.smtp_host, port: c.smtp_port, security: c.smtp_security, ok: false, error: msg });
        console.error(`signup mail: ${via} ${c.smtp_host}:${c.smtp_port} failed`, msg);
        if (!portIssue(msg)) return false;
      }
    }
    return false;
  };

  // 1) senha do servidor: segredo SIGNUP_SMTP_PASSWORD ou o Vault do Supabase (migração 45)
  const vault = process.env["SIGNUP_SMTP_PASSWORD"] ? null : await vaultSmtpPassword(admin);
  const pass = process.env["SIGNUP_SMTP_PASSWORD"] || vault;
  const via = process.env["SIGNUP_SMTP_PASSWORD"] ? "segredo SIGNUP_SMTP_PASSWORD" : "senha no Vault do Supabase";
  if (pass) {
    const user = process.env["SIGNUP_SMTP_USER"] || SIGNUP_FROM;
    const port = Number(process.env["SIGNUP_SMTP_PORT"] || 465);
    const sec = (process.env["SIGNUP_SMTP_SECURITY"] as "ssl" | "starttls" | undefined) || (port === 587 ? "starttls" : "ssl");
    const ok = await tryCfg(via, {
      email: SIGNUP_FROM,
      smtp_host: process.env["SIGNUP_SMTP_HOST"] || "smtp.hostinger.com",
      smtp_port: port,
      smtp_security: sec,
      smtp_username: user,
      smtp_auth: true,
    }, pass);
    if (ok) return { sent: true as const, from: SIGNUP_FROM, attempts };
  } else {
    attempts.push({ via: "senha no Vault do Supabase", host: "-", port: 0, security: "-", ok: false, error: "Senha não cadastrada no Vault (migração 45, passo 2)." });
  }

  // 2) caixa contato@ salva no Core
  try {
    const { data: accounts } = await admin
      .from("mail_accounts")
      .select("*")
      .eq("provider", "imap_smtp")
      .ilike("email", SIGNUP_FROM)
      .order("updated_at", { ascending: false })
      .limit(3);
    if (!accounts?.length)
      attempts.push({ via: "caixa salva no Core", host: "-", port: 0, security: "-", ok: false, error: "Nenhuma caixa contato@coresuitecrm.com.br em Integrações → E-mail." });
    const { getAccountPassword } = await import("@/server/mailAccounts.server");
    for (const acc of (accounts ?? []) as any[]) {
      const pw = await getAccountPassword(acc.id as string);
      if (!pw) {
        attempts.push({ via: "caixa salva no Core", host: acc.smtp_host, port: acc.smtp_port, security: acc.smtp_security, ok: false, error: "Senha da caixa indisponível." });
        continue;
      }
      const ok = await tryCfg("caixa salva no Core", {
        email: SIGNUP_FROM,
        smtp_host: acc.smtp_host,
        smtp_port: Number(acc.smtp_port),
        smtp_security: acc.smtp_security === "starttls" ? "starttls" : "ssl",
        smtp_username: acc.smtp_username || SIGNUP_FROM,
        smtp_auth: acc.smtp_auth !== false,
      }, pw);
      if (ok) return { sent: true as const, from: SIGNUP_FROM, attempts };
    }
  } catch (e) {
    attempts.push({ via: "caixa salva no Core", host: "-", port: 0, security: "-", ok: false, error: (e as Error).message });
  }

  console.error("signup mail: nenhuma forma de enviar como contato@coresuitecrm.com.br");
  return { sent: false as const, from: null, attempts };
}

/** Senha da caixa contato@ guardada no Vault do Supabase (função da migração 45; só service_role). */
export async function vaultSmtpPassword(admin: Admin): Promise<string | null> {
  try {
    const { data, error } = await (admin as any).rpc("signup_smtp_password");
    if (error || typeof data !== "string" || !data) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Como o e-mail do cadastro sai (Central › Configuração de e-mail, app_config "signup_mail_mode"):
 * - "supabase": o próprio Supabase Auth envia, pelo SMTP da Hostinger configurado no painel do
 *   Supabase (Authentication › SMTP), com o modelo "Confirm signup" apontando para /auth/callback.
 *   É o caminho que funciona quando a hospedagem do Core não deixa abrir conexão SMTP.
 * - "smtp" (padrão): o Core conecta no SMTP (sendAsSignupMailbox).
 */
export async function signupMailMode(admin: Admin): Promise<"supabase" | "smtp"> {
  try {
    const { data } = await admin.from("app_config").select("value").eq("key", "signup_mail_mode").maybeSingle();
    return (data?.value as { mode?: string } | null)?.mode === "supabase" ? "supabase" : "smtp";
  } catch {
    return "smtp";
  }
}

async function anonClient() {
  const { createClient } = await import("@supabase/supabase-js");
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = await import("@/integrations/supabase/env");
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Supabase Auth manda o e-mail de confirmação (conta ainda não confirmada). */
export async function sendViaSupabaseAuth(email: string, origin: string) {
  const sb = await anonClient();
  const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${origin}/auth/callback` } });
  const attempt: MailAttempt = { via: "Supabase Auth (SMTP do Supabase)", host: "supabase", port: 0, security: "-", ok: !error, ...(error ? { error: error.message } : {}) };
  return { sent: !error, from: error ? null : SIGNUP_FROM, attempts: [attempt] };
}

/** Teste pelo Supabase Auth: link de acesso para quem já tem conta (mesmo SMTP do cadastro). */
export async function testViaSupabaseAuth(email: string, origin: string) {
  const sb = await anonClient();
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` } });
  const attempt: MailAttempt = { via: "Supabase Auth (link de acesso)", host: "supabase", port: 0, security: "-", ok: !error, ...(error ? { error: /signups not allowed|not found|user/i.test(error.message) ? `${error.message} — use um e-mail que já tem conta no Core.` : error.message } : {}) };
  return { sent: !error, from: error ? null : SIGNUP_FROM, attempts: [attempt] };
}

/** 3) e-mail de verificação do cadastro (só como contato@coresuitecrm.com.br). */
export async function sendVerification(admin: Admin, d: LandingInput, link: string, origin: string) {
  if ((await signupMailMode(admin)) === "supabase") return sendViaSupabaseAuth(d.email, origin);
  const mail = verificationMail(d, link, origin);
  return sendAsSignupMailbox(admin, { to: d.email, toName: d.nome, subject: mail.subject, text: mail.text, html: mail.html });
}

/** 4) lead no CRM da Hublynx (pipeline principal, primeira etapa) + automações da etapa. */
export async function addLandingLead(
  admin: Admin,
  d: LandingInput,
  trial: { userId: string; organizationId: string },
): Promise<string | null> {
  try {
    const org = await hublynxOrg(admin);
    let ownerId = org.ownerId;

    let pipe = await admin
      .from("pipelines")
      .select("id, owner_id")
      .eq("organization_id", org.id)
      .order("position")
      .limit(1)
      .maybeSingle();
    if (!pipe.data && ownerId) {
      pipe = await admin.from("pipelines").select("id, owner_id").eq("owner_id", ownerId).order("position").limit(1).maybeSingle();
    }
    if (pipe.data?.owner_id) ownerId = ownerId ?? (pipe.data.owner_id as string);
    if (!ownerId) throw new Error("Hublynx sem dono para o lead");

    let stageId: string | null = null;
    if (pipe.data?.id) {
      const { data: st } = await admin
        .from("pipeline_stages")
        .select("id")
        .eq("pipeline_id", pipe.data.id)
        .order("position")
        .limit(1)
        .maybeSingle();
      stageId = (st?.id as string | undefined) ?? null;
    }

    const raw = {
      origem: "landing-coresuitecrm",
      interesse: d.interesse ?? "teste",
      equipe: d.equipe ?? null,
      plano: "teste_14_dias",
      trial_user_id: trial.userId,
      trial_organization_id: trial.organizationId,
      trial_started_at: new Date().toISOString(),
      email_confirmado: false,
    };

    const { findDuplicate, duplicateMark } = await import("@/lib/pipeline/duplicates.server");
    const dup = await findDuplicate(admin as never, org.id, d.email, d.telefone);
    const mark = dup ? duplicateMark(dup) : null;

    const tags = ["teste-gratis", "landing"];
    if (d.interesse === "demonstracao") tags.push("pediu-demonstracao");

    const { data: lead, error } = await admin
      .from("leads")
      .insert({
        name: d.nome.slice(0, 200),
        company: d.empresa.slice(0, 200),
        email: d.email,
        phone: d.telefone,
        source: LANDING_SOURCE,
        value: 169.9,
        utm_source: d.utm_source ?? null,
        utm_medium: d.utm_medium ?? null,
        utm_campaign: d.utm_campaign ?? null,
        utm_content: d.utm_content ?? null,
        utm_term: d.utm_term ?? null,
        landing_url: d.landing_url ?? null,
        referrer: d.referrer ?? null,
        tags,
        temperature: "quente",
        owner_id: ownerId,
        organization_id: org.id,
        stage_id: stageId,
        metadata: mark ? { ...raw, ...mark } : raw,
      })
      .select("id")
      .single();
    if (error || !lead) throw new Error(error?.message ?? "lead não criado");

    await admin
      .from("lead_events")
      .insert({
        lead_id: lead.id,
        owner_id: ownerId,
        kind: "note",
        title: "Cadastrou-se para o teste grátis de 14 dias",
        description: `Cadastro pela landing. Empresa de teste criada (${d.empresa}). E-mail de verificação enviado. Equipe: ${d.equipe ?? "não informado"}.`,
      })
      .then(
        () => null,
        () => null,
      );

    if (stageId) {
      const { fireLeadAutomations } = await import("@/lib/automations/engine.server");
      await fireLeadAutomations({ leadId: lead.id as string, event: { kind: "enter" } });
    }
    return lead.id as string;
  } catch (e) {
    // o lead nunca impede a pessoa de usar o teste: fica no log para conferir
    console.error("landing signup: lead failed", (e as Error).message);
    return null;
  }
}
