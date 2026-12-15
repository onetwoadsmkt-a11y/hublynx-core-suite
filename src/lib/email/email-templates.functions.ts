import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildEmailHtml, DEFAULT_FIELDS, EMAIL_KINDS, managementKeys, type EmailFields, type EmailKind } from "./core-email";

/**
 * Central › Configuração de e-mail › Modelos de e-mail. Rascunhos em app_config
 * ("email_template:<tipo>"); publicação pela API de gestão do Supabase com o token guardado no
 * Vault (migração 46). Só a administração da plataforma. O token nunca sai do servidor.
 */

const KINDS = EMAIL_KINDS.map((k) => k.kind) as [EmailKind, ...EmailKind[]];
const fieldsSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  eyebrow: z.string().max(80),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(2000),
  button: z.string().trim().min(1).max(60),
  steps: z.string().max(1200),
  note: z.string().max(400),
});

async function adminDb(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const { data: pa } = await db.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!pa) throw new Error("Acesso restrito à administração da plataforma.");
  return db;
}

async function managementToken(db: any): Promise<string | null> {
  try {
    const { data, error } = await db.rpc("supabase_management_token");
    return !error && typeof data === "string" && data ? data : null;
  } catch {
    return null;
  }
}

async function projectRef() {
  const { SUPABASE_URL } = await import("@/integrations/supabase/env");
  return new URL(SUPABASE_URL).hostname.split(".")[0]!;
}

async function readDrafts(db: any): Promise<Partial<Record<EmailKind, EmailFields>>> {
  const { data } = await db.from("app_config").select("key, value").like("key", "email_template:%");
  const out: Partial<Record<EmailKind, EmailFields>> = {};
  for (const r of (data ?? []) as any[]) {
    const kind = String(r.key).split(":")[1] as EmailKind;
    const parsed = fieldsSchema.safeParse(r.value?.fields);
    if (KINDS.includes(kind) && parsed.success) out[kind] = parsed.data;
  }
  return out;
}

export const listEmailTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await adminDb(context.userId);
    const [drafts, token, ref] = await Promise.all([readDrafts(db), managementToken(db), projectRef()]);
    let live: Record<string, string> | null = null;
    let liveError: string | null = null;
    if (token) {
      try {
        const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) live = (await res.json()) as Record<string, string>;
        else liveError = res.status === 401 ? "Token recusado pelo Supabase (vencido ou sem permissão)." : `Supabase respondeu ${res.status}.`;
      } catch {
        liveError = "Não foi possível falar com a API do Supabase.";
      }
    }
    return {
      token: !!token,
      liveError,
      templates: EMAIL_KINDS.map((k) => {
        const fields = drafts[k.kind] ?? DEFAULT_FIELDS[k.kind];
        const keys = managementKeys(k.kind);
        const html = buildEmailHtml(k.kind, fields);
        const liveHtml = live ? (live[keys.content] ?? null) : null;
        const liveSubject = live ? (live[keys.subject] ?? null) : null;
        return {
          ...k,
          fields,
          custom: !!drafts[k.kind],
          published: live ? liveHtml === html && liveSubject === fields.subject : null,
          liveSubject,
        };
      }),
    };
  });

export const saveEmailTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(KINDS), fields: fieldsSchema.nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.userId);
    const key = `email_template:${data.kind}`;
    const { error } = data.fields
      ? await db.from("app_config").upsert({ key, value: { fields: data.fields }, updated_at: new Date().toISOString() }, { onConflict: "key" })
      : await db.from("app_config").delete().eq("key", key);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const publishEmailTemplates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kinds: z.array(z.enum(KINDS)).min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.userId);
    const token = await managementToken(db);
    if (!token) throw new Error("Falta o token de gestão do Supabase (migração 46).");
    const drafts = await readDrafts(db);
    const body: Record<string, string> = {};
    for (const kind of data.kinds) {
      const fields = drafts[kind] ?? DEFAULT_FIELDS[kind];
      const keys = managementKeys(kind);
      body[keys.subject] = fields.subject;
      body[keys.content] = buildEmailHtml(kind, fields);
    }
    const res = await fetch(`https://api.supabase.com/v1/projects/${await projectRef()}/config/auth`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const text = (await res.text().catch(() => "")).slice(0, 200);
      throw new Error(res.status === 401 ? "Token recusado pelo Supabase (vencido ou sem permissão)." : `Supabase recusou (${res.status}): ${text}`);
    }
    return { ok: true as const, published: data.kinds.length };
  });
