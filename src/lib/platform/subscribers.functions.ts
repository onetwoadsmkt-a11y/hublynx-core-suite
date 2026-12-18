import {quote,tiers,type Package} from "@/lib/billing/catalog";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DEFAULT_PACKAGES, orgLimits, type StoragePackage } from "@/lib/platform/storage-plans";
import { CORE_MODULES } from "@/lib/org/modules-map";
import { monthStartBR, DEFAULT_AI_QUOTA } from "@/lib/ai/core-ai-plan";
import { computeBill, memberKind } from "@/lib/billing/pricing";
import { todayBR } from "@/lib/billing/plans";
import { loadPriceTable } from "@/lib/billing/price-table.server";
import { countMembers, readTerms } from "@/lib/billing/my-billing.functions";

/**
 * Central de Assinaturas (por empresa): lista e ficha do assinante com usuários, status,
 * dados da empresa, cobrança, consumo de banco, consumo de IA e liberação de módulos.
 * Só a administração da plataforma. Nunca devolve tokens, chaves ou dados de cartão.
 */

type Db = { from: (t: string) => any; auth: any; rpc: (fn: string, args: any) => any };
const uuid = z.string().uuid();
const missing = (e: any) => !!e && (e.code === "42P01" || e.code === "42703" || e.code === "PGRST205" || e.code === "PGRST204" || /does not exist|schema cache/i.test(e.message ?? ""));

async function adminDb(supabase: any, userId: string): Promise<Db> {
  const { data: superRow } = await supabase.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!superRow) {
    const { data: roleRow } = await supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle();
    if (!roleRow) throw new Error("Acesso restrito à administração da plataforma.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

async function packages(db: Db): Promise<StoragePackage[]> {
  const { data, error } = await db.from("storage_packages").select("*").eq("active", true).order("sort_order");
  if (error || !data?.length) return DEFAULT_PACKAGES;
  return (data as any[]).map((p) => ({
    code: p.code,
    name: p.name,
    database_mb: Number(p.database_mb),
    storage_mb: Number(p.storage_mb),
    monthly_price: p.monthly_price === null ? null : Number(p.monthly_price),
    is_base: !!p.is_base,
    sort_order: Number(p.sort_order ?? 0),
  }));
}

async function readAll<T>(q: () => any): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const r = await q().range(i, i + 999);
    if (r.error) {
      if (missing(r.error)) return out;
      throw new Error("Não foi possível carregar os dados da Central.");
    }
    out.push(...(r.data as T[]));
    if (r.data.length < 1000) return out;
  }
}

/** Situação comercial em uma palavra (para a lista e a ficha). */
export function subscriberState(org: { status: string; trial_expires_at?: string | null }, sub: any): string {
  if (org.status === "suspended") return "suspenso";
  if (org.status === "cancelled" || sub?.status === "cancelado" || sub?.billing_status === "cancelado") return "cancelado";
  if (sub?.billing_status === "atrasado") return "atrasado";
  if (org.status === "trial") {
    const end = org.trial_expires_at ? Date.parse(org.trial_expires_at) : NaN;
    return Number.isFinite(end) && end <= Date.now() ? "teste_vencido" : "teste";
  }
  if (sub?.billing_status === "pendente") return "pendente";
  return "ativo";
}

export type SubscriberRow = {
  id: string;
  name: string;
  responsible: string | null;
  email: string | null;
  state: string;
  plan: string | null;
  price: number;
  cycle: string | null;
  viaAsaas: boolean;
  users: number;
  contractedUsers: number;
  modules: string[];
  databaseMb: number;
  databaseLimitMb: number;
  storageMb: number;
  storageLimitMb: number;
  aiUsed: number;
  aiQuota: number | null;
  /** mensalidade pela tabela (contrato + usuários + Core AI) */
  monthly: number;
  contract: boolean;
  trialEndsAt: string | null;
  createdAt: string | null;
};

export const listSubscriberHub = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ rows: SubscriberRow[]; aiReady: boolean }> => {
    const db = await adminDb(context.supabase, context.userId);
    const [orgs, mods, orgMods, members, subs, usage, pkgs, aiPlans, aiUsage, perms, termsRes] = await Promise.all([
      readAll<any>(() => db.from("organizations").select("*").order("name")),
      readAll<any>(() => db.from("modules").select("id, code").order("id")),
      readAll<any>(() => db.from("organization_modules").select("organization_id, module_id, enabled").order("id")),
      readAll<any>(() => db.from("organization_members").select("organization_id, user_id, status, role").order("id")),
      readAll<any>(() => db.from("subscriptions").select("*").not("organization_id", "is", null).order("id")),
      readAll<any>(() =>
        db.from("organization_usage").select("organization_id, storage_mb, database_mb, measured_at").order("measured_at", { ascending: false }),
      ),
      packages(db),
      db.from("org_ai_plans").select("*"),
      readAll<any>(() => db.from("ai_usage").select("organization_id, units").gte("created_at", monthStartBR()).order("id")),
      readAll<any>(() => db.from("user_module_permissions").select("organization_id, user_id, module_id, can_access").order("id")),
      db.from("org_contract_terms").select("*"),
    ]);
    const termsByOrg = new Map<string, any>(((termsRes.error ? [] : termsRes.data) ?? []).map((t: any) => [t.organization_id, t]));
    const today = todayBR();
    const prices = await loadPriceTable(db);
    const aiReady = !missing(aiPlans.error);
    const codeById = new Map<string, string>(mods.map((m) => [m.id, m.code]));
    const latest = new Map<string, any>();
    for (const u of usage) if (!latest.has(u.organization_id)) latest.set(u.organization_id, u);
    const subByOrg = new Map<string, any>();
    for (const s of subs) if (!subByOrg.has(s.organization_id)) subByOrg.set(s.organization_id, s);
    const planByOrg = new Map<string, any>(((aiPlans.data ?? []) as any[]).map((p) => [p.organization_id, p]));
    const aiByOrg = new Map<string, number>();
    for (const u of aiUsage) aiByOrg.set(u.organization_id, (aiByOrg.get(u.organization_id) ?? 0) + Number(u.units ?? 1));

    const packs=await readAll<Package & {organization_id:string}>(()=>db.from("core_packages").select("*").order("organization_id"));
    const rows = orgs.map((o): SubscriberRow => {
      const sub = subByOrg.get(o.id);
      const lim = orgLimits(pkgs, o.storage_package ?? null);
      const modules = orgMods
        .filter((m) => m.organization_id === o.id && m.enabled)
        .map((m) => codeById.get(m.module_id))
        .filter((c): c is string => !!c && (CORE_MODULES as readonly string[]).includes(c));
      const plan = planByOrg.get(o.id);
      const people = { full: 0, project: 0, portal: 0 };
      for (const m of members) {
        if (m.organization_id !== o.id || m.status !== "active") continue;
        const ms = perms.filter((p) => p.organization_id === o.id && p.user_id === m.user_id && p.can_access).map((p) => codeById.get(p.module_id) ?? "");
        const k = memberKind({ role: m.role ?? "user", modules: ms });
        if (k === "completo") people.full++;
        else if (k === "projeto") people.project++;
        else people.portal++;
      }
      const t = termsByOrg.get(o.id);
      const assigned=packs.find(p=>p.organization_id===o.id);
      const bill = assigned?quote(assigned.config).bill:computeBill({
        ...people,
        cycle: sub?.billing_cycle === "anual" || sub?.billing_cycle === "YEARLY" ? "anual" : "mensal",
        terms: t ? { fixedPrice: t.fixed_price === null ? null : Number(t.fixed_price), includedUsers: t.included_users, userCap: Number(t.user_cap ?? 10), autoRenew: t.auto_renew !== false } : null,
        ai: modules.includes("core_ai") ? { quota: Number(plan?.monthly_quota ?? DEFAULT_AI_QUOTA), price: plan ? Number(plan.price_monthly) : 0, active: plan ? !!plan.active : true, freeUntil: plan?.free_until ?? null } : null,
        today,
        prices,
      });
      return {
        monthly: bill.total,
        contract: !!t,
        id: o.id,
        name: o.name,
        responsible: o.responsible_name ?? null,
        email: o.email ?? null,
        state: subscriberState(o, sub),
        plan: assigned?tiers[assigned.config.tier].name:sub?.plan ?? null,
        price: Number(sub?.price_monthly ?? 0),
        cycle: sub?.billing_cycle ?? null,
        viaAsaas: !!sub?.asaas_subscription_id,
        users: members.filter((m) => m.organization_id === o.id && m.status === "active" && m.role !== "guest").length,
        contractedUsers: Number(o.contracted_users ?? 0),
        modules,
        databaseMb: Number(latest.get(o.id)?.database_mb ?? 0),
        databaseLimitMb: lim.database_mb,
        storageMb: Number(latest.get(o.id)?.storage_mb ?? 0),
        storageLimitMb: lim.storage_mb,
        aiUsed: aiByOrg.get(o.id) ?? 0,
        aiQuota: modules.includes("core_ai") ? Number(plan?.monthly_quota ?? DEFAULT_AI_QUOTA) : null,
        trialEndsAt: o.trial_expires_at ?? null,
        createdAt: o.created_at ?? null,
      };
    });
    return { rows, aiReady };
  });

export const getSubscriberDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orgId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    const id = data.orgId;
    const { data: org, error } = await db.from("organizations").select("*").eq("id", id).maybeSingle();
    if (error || !org) throw new Error("Empresa não encontrada.");

    const [mods, orgMods, members, perms, subRes, usageRes, pkgs, planRes, aiRows, events, users] = await Promise.all([
      readAll<any>(() => db.from("modules").select("id, code, name, active").order("sort_order")),
      readAll<any>(() => db.from("organization_modules").select("module_id, enabled, activated_at").eq("organization_id", id).order("id")),
      readAll<any>(() => db.from("organization_members").select("user_id, role, status, created_at").eq("organization_id", id).order("created_at")),
      readAll<any>(() => db.from("user_module_permissions").select("user_id, module_id, can_access").eq("organization_id", id).order("id")),
      db.from("subscriptions").select("*").eq("organization_id", id).order("updated_at", { ascending: false }).limit(1),
      db.from("organization_usage").select("users_count, storage_mb, database_mb, measured_at").eq("organization_id", id).order("measured_at", { ascending: false }).limit(1),
      packages(db),
      db.from("org_ai_plans").select("*").eq("organization_id", id).maybeSingle(),
      readAll<any>(() =>
        db.from("ai_usage").select("user_id, feature, units, created_at")
          .eq("organization_id", id)
          .gte("created_at", new Date(Date.now() - 183 * 86400_000).toISOString())
          .order("created_at", { ascending: false }),
      ),
      db.from("billing_events").select("event, processed_at, due_date").eq("organization_id", id).order("processed_at", { ascending: false }).limit(12),
      db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    ]);

    const userById = new Map<string, any>(((users?.data?.users ?? []) as any[]).map((u) => [u.id, u]));
    const codeById = new Map<string, string>(mods.map((m) => [m.id, m.code]));
    const enabled = new Set(orgMods.filter((m) => m.enabled).map((m) => codeById.get(m.module_id)).filter(Boolean) as string[]);
    const sub = ((subRes.data ?? []) as any[])[0] ?? null;
    const usage = ((usageRes.data ?? []) as any[])[0] ?? null;
    const lim = orgLimits(pkgs, org.storage_package ?? null);
    const aiReady = !missing(planRes.error);
    const monthStart = Date.parse(monthStartBR());
    const aiMonth = aiRows.filter((r) => Date.parse(r.created_at) >= monthStart);
    const byMonth = new Map<string, number>();
    for (const r of aiRows) {
      const k = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(r.created_at));
      byMonth.set(k, (byMonth.get(k) ?? 0) + Number(r.units ?? 1));
    }
    const byUser = new Map<string, number>();
    for (const r of aiMonth) byUser.set(r.user_id ?? "", (byUser.get(r.user_id ?? "") ?? 0) + Number(r.units ?? 1));
    const nameOf = (uid: string) => {
      const u = userById.get(uid);
      return (u?.user_metadata?.full_name as string | undefined) || u?.email || "—";
    };

    const [terms, people, prices] = await Promise.all([readTerms(db, id), countMembers(db, id), loadPriceTable(db)]);
    const aiOn = enabled.has("core_ai");
    const {data:assigned}=await db.from("core_packages").select("*").eq("organization_id",id).maybeSingle();
    const bill = assigned?quote(assigned.config).bill:computeBill({
      full: people.full,
      project: people.project,
      portal: people.portal,
      cycle: sub?.billing_cycle === "anual" || sub?.billing_cycle === "YEARLY" ? "anual" : "mensal",
      terms: terms.configured ? terms : null,
      ai: aiOn ? { quota: Number(planRes.data?.monthly_quota ?? DEFAULT_AI_QUOTA), price: planRes.data ? Number(planRes.data.price_monthly) : 0, active: planRes.data ? !!planRes.data.active : true, freeUntil: (planRes.data?.free_until ?? null) as string | null } : null,
      today: todayBR(),
      prices,
    });

    return {
      prices,
      terms: { configured: terms.configured, fixedPrice: terms.fixedPrice, includedUsers: terms.includedUsers, userCap: terms.userCap, autoRenew: terms.autoRenew, notes: terms.notes },
      people: { full: people.full, project: people.project, portal: people.portal },
      bill,
      org: {
        id: org.id as string,
        name: org.name as string,
        slug: (org.slug ?? null) as string | null,
        document: (org.document ?? null) as string | null,
        responsible_name: (org.responsible_name ?? null) as string | null,
        email: (org.email ?? null) as string | null,
        phone: (org.phone ?? null) as string | null,
        status: (org.status ?? "active") as string,
        contracted_users: Number(org.contracted_users ?? 0),
        trial_expires_at: (org.trial_expires_at ?? null) as string | null,
        created_at: (org.created_at ?? null) as string | null,
        storage_package: (org.storage_package ?? null) as string | null,
      },
      state: subscriberState(org, sub),
      subscription: sub
        ? {
            plan: (assigned?tiers[(assigned as Package).config.tier].name:sub.plan ?? null) as string | null,
            status: (sub.status ?? null) as string | null,
            price_monthly: Number(sub.price_monthly ?? 0),
            billing_cycle: (sub.billing_cycle ?? null) as string | null,
            billing_status: (sub.billing_status ?? null) as string | null,
            current_period_end: (sub.current_period_end ?? null) as string | null,
            last_payment_at: (sub.last_payment_at ?? null) as string | null,
            billing_email: (sub.billing_email ?? null) as string | null,
            via_asaas: !!sub.asaas_subscription_id,
            last_invoice_url: (sub.last_invoice_url ?? null) as string | null,
            started_at: (sub.started_at ?? sub.created_at ?? null) as string | null,
          }
        : null,
      billingEvents: ((events.error ? [] : events.data) ?? []) as { event: string; processed_at: string; due_date: string | null }[],
      members: members.map((m) => {
        const u = userById.get(m.user_id);
        return {
          user_id: m.user_id as string,
          name: nameOf(m.user_id),
          email: (u?.email ?? null) as string | null,
          role: m.role as string,
          status: m.status as string,
          last_sign_in_at: (u?.last_sign_in_at ?? null) as string | null,
          banned: !!u?.banned_until && Date.parse(u.banned_until) > Date.now(),
          kind: people.kindOf.get(m.user_id) ?? null,
          modules: perms
            .filter((p) => p.user_id === m.user_id && p.can_access)
            .map((p) => codeById.get(p.module_id))
            .filter(Boolean) as string[],
        };
      }),
      modules: mods
        .filter((m) => (CORE_MODULES as readonly string[]).includes(m.code))
        .map((m) => ({ id: m.id as string, code: m.code as string, name: m.name as string, enabled: enabled.has(m.code) })),
      catalogMissing: CORE_MODULES.filter((c) => !mods.some((m) => m.code === c)),
      usage: {
        database_mb: Number(usage?.database_mb ?? 0),
        storage_mb: Number(usage?.storage_mb ?? 0),
        measured_at: (usage?.measured_at ?? null) as string | null,
        database_limit_mb: lim.database_mb,
        storage_limit_mb: lim.storage_mb,
        package: lim.extra?.name ?? null,
        packages: pkgs.filter((p) => !p.is_base).map((p) => ({ code: p.code, name: p.name })),
      },
      ai: {
        ready: aiReady,
        configured: !!planRes.data,
        quota: Number(planRes.data?.monthly_quota ?? DEFAULT_AI_QUOTA),
        price: Number(planRes.data?.price_monthly ?? 0),
        active: planRes.data ? !!planRes.data.active : true,
        freeUntil: (planRes.data?.free_until ?? null) as string | null,
        used: aiMonth.reduce((a, r) => a + Number(r.units ?? 1), 0),
        history: [...byMonth.entries()].reverse().map(([month, units]) => ({ month, units })),
        byUser: [...byUser.entries()].map(([uid, units]) => ({ name: uid ? nameOf(uid) : "—", units })).sort((a, b) => b.units - a.units),
      },
    };
  });

export type SubscriberDetail = Awaited<ReturnType<typeof getSubscriberDetail>>;

export const saveAiPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      orgId: uuid,
      monthly_quota: z.number().int().min(0).max(1_000_000),
      price_monthly: z.number().min(0).max(1_000_000),
      active: z.boolean(),
      free_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    const row: Record<string, unknown> = {
      organization_id: data.orgId,
      monthly_quota: data.monthly_quota,
      price_monthly: data.price_monthly,
      active: data.active,
      updated_at: new Date().toISOString(),
    };
    if (data.free_until !== undefined) row.free_until = data.free_until;
    const { error } = await db.from("org_ai_plans").upsert(row, { onConflict: "organization_id" });
    if (error) throw new Error(missing(error) ? "Rode a migração 42 para salvar o plano Core AI." : error.message);
    return { ok: true as const };
  });

/** Condições do contrato: mensalidade fixa, usuários incluídos, teto e renovação automática (migração 43). */
export const saveContractTerms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      orgId: uuid,
      fixed_price: z.number().min(0).max(1_000_000).nullable(),
      included_users: z.number().int().min(0).max(5000).nullable(),
      user_cap: z.number().int().min(0).max(5000),
      auto_renew: z.boolean(),
      notes: z.string().max(500).nullable(),
      clear: z.boolean().default(false),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    if (data.clear) {
      const { error } = await db.from("org_contract_terms").delete().eq("organization_id", data.orgId);
      if (error) throw new Error(missing(error) ? "Rode a migração 43 para salvar condições de contrato." : error.message);
      return { ok: true as const };
    }
    const { error } = await db.from("org_contract_terms").upsert(
      {
        organization_id: data.orgId,
        fixed_price: data.fixed_price,
        included_users: data.included_users,
        user_cap: data.user_cap,
        auto_renew: data.auto_renew,
        notes: data.notes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id" },
    );
    if (error) throw new Error(missing(error) ? "Rode a migração 43 para salvar condições de contrato." : error.message);
    return { ok: true as const };
  });

/** Contrato manual (fora do Asaas): plano, mensalidade e situação da assinatura. */
export const saveSubscriberPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      orgId: uuid,
      plan: z.string().trim().min(1).max(80),
      price_monthly: z.number().min(0).max(1_000_000),
      status: z.enum(["ativo", "trial", "suspenso", "cancelado"]),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    const now = new Date().toISOString();
    const { data: existing } = await db.from("subscriptions").select("id").eq("organization_id", data.orgId).limit(1);
    const row = (existing ?? [])[0];
    if (row) {
      const { error } = await db
        .from("subscriptions")
        .update({ plan: data.plan, price_monthly: data.price_monthly, monthly_price: data.price_monthly, status: data.status, updated_at: now })
        .eq("id", row.id);
      if (error) throw new Error(error.message);
    } else {
      const { data: org } = await db.from("organizations").select("name, legacy_owner_id").eq("id", data.orgId).single();
      let owner = org?.legacy_owner_id as string | null;
      if (!owner) {
        const { data: adm } = await db
          .from("organization_members").select("user_id")
          .eq("organization_id", data.orgId).eq("role", "org_admin").eq("status", "active").limit(1);
        owner = (adm ?? [])[0]?.user_id ?? null;
      }
      if (!owner) throw new Error("A empresa precisa de um administrador antes de ter assinatura.");
      const { error } = await db.from("subscriptions").insert({
        user_id: owner,
        organization_id: data.orgId,
        account_name: org?.name ?? null,
        plan: data.plan,
        status: data.status,
        price_monthly: data.price_monthly,
        monthly_price: data.price_monthly,
        started_at: now,
      });
      if (error) throw new Error(error.message);
    }
    // a empresa acompanha a assinatura manual
    const orgStatus = data.status === "ativo" ? "active" : data.status === "trial" ? "trial" : data.status === "suspenso" ? "suspended" : "cancelled";
    await db.from("organizations").update({ status: orgStatus, updated_at: now }).eq("id", data.orgId);
    return { ok: true as const };
  });

/** Mede o consumo de banco e arquivos só desta empresa (função do banco, migração 28). */
export const measureSubscriberUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orgId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    const measured = await db.rpc("org_usage_bytes", { _org: data.orgId });
    const m = Array.isArray(measured.data) ? measured.data[0] : measured.data;
    if (measured.error || !m) throw new Error("Medição indisponível: use “Medir todas” em Consumo.");
    const { count } = await db
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", data.orgId)
      .eq("status", "active");
    const { error } = await db.from("organization_usage").insert({
      organization_id: data.orgId,
      users_count: count ?? 0,
      storage_mb: Number((Number(m.files_bytes ?? 0) / 1048576).toFixed(2)),
      database_mb: Number((Number(m.database_bytes ?? 0) / 1048576).toFixed(2)),
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ---------------------------------------------------------------- configuração de planos

export const getPriceConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await adminDb(context.supabase, context.userId);
    const prices = await loadPriceTable(db);
    const { data } = await db
      .from("pricing_config")
      .select("key, value, valid_from, note")
      .like("key", "core.%")
      .order("valid_from", { ascending: false })
      .limit(30);
    return { prices, history: ((data ?? []) as any[]).map((r) => ({ key: r.key as string, value: Number(r.value), at: r.valid_from as string, note: (r.note ?? null) as string | null })) };
  });

const money = z.number().min(0).max(100_000);
const count = z.number().int().min(0).max(100_000);

export const savePriceConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      core: money, coreAnnualMonthly: money, includedFullUsers: count, extraFullUser: money, projectUser: money,
      userCap: count, aiIncluded: count, ai1Quota: count, ai1Price: money, ai2Quota: count, ai2Price: money,
      note: z.string().trim().max(200).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    const { PRICE_KEYS } = await import("@/lib/billing/pricing");
    const current = await loadPriceTable(db);
    const now: Record<string, number> = {
      [PRICE_KEYS.core]: current.core, [PRICE_KEYS.coreAnnualMonthly]: current.coreAnnualMonthly,
      [PRICE_KEYS.includedFullUsers]: current.includedFullUsers, [PRICE_KEYS.extraFullUser]: current.extraFullUser,
      [PRICE_KEYS.projectUser]: current.projectUser, [PRICE_KEYS.userCap]: current.userCap, [PRICE_KEYS.aiIncluded]: current.aiIncluded,
      [PRICE_KEYS.ai1Quota]: current.aiPacks[0]!.quota, [PRICE_KEYS.ai1Price]: current.aiPacks[0]!.price,
      [PRICE_KEYS.ai2Quota]: current.aiPacks[1]!.quota, [PRICE_KEYS.ai2Price]: current.aiPacks[1]!.price,
    };
    const next: Record<string, number> = {
      [PRICE_KEYS.core]: data.core, [PRICE_KEYS.coreAnnualMonthly]: data.coreAnnualMonthly,
      [PRICE_KEYS.includedFullUsers]: data.includedFullUsers, [PRICE_KEYS.extraFullUser]: data.extraFullUser,
      [PRICE_KEYS.projectUser]: data.projectUser, [PRICE_KEYS.userCap]: data.userCap, [PRICE_KEYS.aiIncluded]: data.aiIncluded,
      [PRICE_KEYS.ai1Quota]: data.ai1Quota, [PRICE_KEYS.ai1Price]: data.ai1Price,
      [PRICE_KEYS.ai2Quota]: data.ai2Quota, [PRICE_KEYS.ai2Price]: data.ai2Price,
    };
    let changed = 0;
    for (const [key, value] of Object.entries(next)) {
      if (Math.abs((now[key] ?? NaN) - value) < 0.001) continue;
      await db.from("pricing_config").update({ active: false }).eq("key", key).eq("active", true);
      const { error } = await db.from("pricing_config").insert({ key, value, note: data.note ?? null, changed_by: context.userId });
      if (error) throw new Error(error.message);
      changed++;
    }
    return { ok: true as const, changed };
  });

// ---------------------------------------------------------------- ativar, desativar e excluir

const HUBLYNX_ORG = "2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f";

/** Desativar = empresa suspensa (ninguém entra, dados guardados). Ativar = volta a ativa. */
export const setSubscriberActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orgId: uuid, active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    if (data.orgId === HUBLYNX_ORG) throw new Error("A empresa da Hublynx não pode ser desativada por aqui.");
    const now = new Date().toISOString();
    const { error } = await db.from("organizations").update({ status: data.active ? "active" : "suspended", updated_at: now }).eq("id", data.orgId);
    if (error) throw new Error(error.message);
    await db.from("subscriptions").update({ status: data.active ? "ativo" : "suspenso", updated_at: now }).eq("organization_id", data.orgId);
    return { ok: true as const };
  });

/**
 * Excluir de vez: só empresa já desativada e com o nome digitado. Apaga todos os dados da
 * empresa numa transação (função delete_organization, migração 44) e depois os logins que só
 * pertenciam a ela (nunca administradores da plataforma).
 */
export const deleteSubscriberOrg = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orgId: uuid, confirmName: z.string().trim().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context.supabase, context.userId);
    if (data.orgId === HUBLYNX_ORG) throw new Error("A empresa da Hublynx não pode ser excluída.");
    const { data: org } = await db.from("organizations").select("name, status").eq("id", data.orgId).maybeSingle();
    if (!org) throw new Error("Empresa não encontrada.");
    if (org.status !== "suspended" && org.status !== "cancelled") throw new Error("Desative a conta antes de excluir.");
    if (org.name.trim().toLowerCase() !== data.confirmName.trim().toLowerCase()) throw new Error("O nome digitado não confere.");
    const { data: members, error: memberError } = await db.from("organization_members").select("user_id").eq("organization_id", data.orgId);
    if (memberError || !members) throw new Error("Não foi possível conferir os usuários da empresa.");
    const ids = [...new Set(((members ?? []) as any[]).map((m) => m.user_id as string))];
    const { error } = await db.rpc("delete_organization", { _org: data.orgId });
    if (error) {
      if (/function .*delete_organization|does not exist|schema cache/i.test(error.message)) throw new Error("Rode a migração 44 para excluir contas.");
      throw new Error(`O banco não apagou a empresa (ela continua desativada): ${error.message}`);
    }
    let users = 0, pending = 0;
    for (const uid of ids) {
      if (uid === context.userId) continue;
      const [{ count, error: countError }, { data: pa, error: adminError }] = await Promise.all([
        db.from("organization_members").select("id", { count: "exact", head: true }).eq("user_id", uid),
        db.from("platform_admins").select("user_id").eq("user_id", uid).maybeSingle(),
      ]);
      if (countError || adminError || count == null) { pending++; continue; }
      if (count !== 0 || pa) continue;
      const del = await db.auth.admin.deleteUser(uid);
      if (!del.error) users++; else pending++;
    }
    return { ok: true as const, users, pending };
  });
