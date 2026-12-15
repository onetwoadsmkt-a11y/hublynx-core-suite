import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DEFAULT_AI_QUOTA, monthStartBR } from "./core-ai-plan";

/**
 * Franquia do Core AI (migração 42: org_ai_plans + ai_usage). Toda análise passa por
 * `reserveCoreAi` antes de chamar a IA: confere o vínculo, o módulo e o saldo do mês e
 * registra o uso; `refundCoreAi` devolve se a análise falhar. Sem a migração, nada é
 * contado nem bloqueado.
 */

type Db = { from: (t: string) => any };
const missing = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

async function admin(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

async function canUse(db: Db, userId: string, orgId: string) {
  const { data: pa } = await db.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (pa) return true;
  const { data: m } = await db
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return !!m && m.role !== "guest";
}

export async function readAiPlan(db: Db, orgId: string) {
  const plan = await db.from("org_ai_plans").select("monthly_quota, price_monthly, active, updated_at").eq("organization_id", orgId).maybeSingle();
  if (missing(plan.error)) return null;
  const used = await db
    .from("ai_usage")
    .select("units")
    .eq("organization_id", orgId)
    .gte("created_at", monthStartBR())
    .limit(10000);
  const total = ((used.data ?? []) as any[]).reduce((a, r) => a + Number(r.units ?? 1), 0);
  return {
    configured: !!plan.data,
    quota: plan.data ? Number(plan.data.monthly_quota) : DEFAULT_AI_QUOTA,
    price: plan.data ? Number(plan.data.price_monthly) : 0,
    active: plan.data ? !!plan.data.active : true,
    used: total,
    updatedAt: (plan.data?.updated_at as string | undefined) ?? null,
  };
}

async function moduleEnabled(db: Db, orgId: string) {
  const { data: mod } = await db.from("modules").select("id").eq("code", "core_ai").maybeSingle();
  if (!mod) return true; // antes da migração 42 a tela já filtra (só Valesafe)
  const { data } = await db.from("organization_modules").select("enabled").eq("organization_id", orgId).eq("module_id", mod.id).maybeSingle();
  return !!data?.enabled;
}

export const reserveCoreAi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: z.string().uuid(), feature: z.enum(["analise_lead", "pergunta_lead"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await admin();
    if (!(await canUse(db, context.userId, data.organizationId))) throw new Error("Sem acesso ao Core AI desta empresa.");
    if (!(await moduleEnabled(db, data.organizationId))) throw new Error("O Core AI não está contratado para esta empresa.");
    const plan = await readAiPlan(db, data.organizationId);
    if (!plan) return { id: null as string | null, used: 0, quota: 0 };
    if (!plan.active) throw new Error("O plano Core AI está pausado. Fale com a Hublynx.");
    if (plan.used >= plan.quota)
      throw new Error(`A franquia do Core AI deste mês acabou (${plan.quota} análises). Fale com a Hublynx para ampliar.`);
    const { data: row, error } = await db
      .from("ai_usage")
      .insert({ organization_id: data.organizationId, user_id: context.userId, feature: data.feature, units: 1 })
      .select("id")
      .single();
    if (error) {
      if (missing(error)) return { id: null, used: 0, quota: 0 };
      throw new Error("Não foi possível registrar o uso do Core AI.");
    }
    return { id: row.id as string | null, used: plan.used + 1, quota: plan.quota };
  });

export const refundCoreAi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    await db.from("ai_usage").delete().eq("id", data.id).eq("user_id", context.userId).gte("created_at", since);
    return { ok: true as const };
  });

/**
 * Administração › Assinatura (cliente): o plano assinado e o plano Core AI da empresa.
 * Só membros administradores da empresa (ou a plataforma). Sem dados de pagamento.
 */
export const getMyPlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: pa } = await db.from("platform_admins").select("user_id").eq("user_id", context.userId).maybeSingle();
    if (!pa) {
      const { data: m } = await db
        .from("organization_members").select("role")
        .eq("organization_id", data.organizationId).eq("user_id", context.userId).eq("status", "active").maybeSingle();
      if (!m || m.role !== "org_admin") throw new Error("Só o administrador da empresa vê a assinatura.");
    }
    const [{ data: org }, { data: subs }, members] = await Promise.all([
      db.from("organizations").select("name, status, trial_expires_at, contracted_users").eq("id", data.organizationId).single(),
      db.from("subscriptions").select("*").eq("organization_id", data.organizationId).order("updated_at", { ascending: false }).limit(1),
      db.from("organization_members").select("user_id", { count: "exact", head: true }).eq("organization_id", data.organizationId).eq("status", "active").neq("role", "guest"),
    ]);
    const sub = ((subs ?? []) as any[])[0] ?? null;
    const { data: mod } = await db.from("modules").select("id").eq("code", "core_ai").maybeSingle();
    let aiEnabled = data.organizationId === "bb176c8f-59db-4d67-89ba-9ef29767ae29";
    if (mod) {
      const { data: om } = await db.from("organization_modules").select("enabled").eq("organization_id", data.organizationId).eq("module_id", mod.id).maybeSingle();
      aiEnabled = !!om?.enabled;
    }
    const plan = aiEnabled ? await readAiPlan(db, data.organizationId) : null;
    return {
      plan: {
        name: (sub?.plan ?? null) as string | null,
        status: (sub?.billing_status ?? sub?.status ?? null) as string | null,
        price: Number(sub?.price_monthly ?? 0),
        cycle: (sub?.billing_cycle ?? null) as string | null,
        periodEnd: (sub?.current_period_end ?? null) as string | null,
        orgStatus: (org?.status ?? "active") as string,
        trialEndsAt: (org?.trial_expires_at ?? null) as string | null,
        users: members.count ?? 0,
        contractedUsers: Number(org?.contracted_users ?? 0),
      },
      ai: aiEnabled
        ? { enabled: true, quota: plan?.quota ?? DEFAULT_AI_QUOTA, used: plan?.used ?? 0, price: plan?.price ?? 0, active: plan?.active ?? true }
        : { enabled: false, quota: 0, used: 0, price: 0, active: false },
    };
  });
