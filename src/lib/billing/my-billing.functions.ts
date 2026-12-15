import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeBill, DEFAULT_TERMS, memberKind, type ContractTerms } from "./pricing";
import { readAiPlan } from "@/lib/ai/core-ai.functions";
import { DEFAULT_PACKAGES, orgLimits, type StoragePackage } from "@/lib/platform/storage-plans";
import { todayBR } from "./plans";
import { loadPriceTable } from "./price-table.server";

/**
 * Administração › Assinatura (cliente): plano, mensalidade pela tabela, complementos,
 * uso e faturas. Só o administrador da empresa (ou a plataforma). Sem dados de pagador.
 */

type Db = { from: (t: string) => any };

async function admin(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

export async function readTerms(db: Db, orgId: string): Promise<ContractTerms & { configured: boolean; notes: string | null }> {
  const { data, error } = await db.from("org_contract_terms").select("*").eq("organization_id", orgId).maybeSingle();
  if (error || !data) return { ...DEFAULT_TERMS, configured: false, notes: null };
  return {
    fixedPrice: data.fixed_price === null ? null : Number(data.fixed_price),
    includedUsers: data.included_users === null ? null : Number(data.included_users),
    userCap: Number(data.user_cap ?? 10),
    autoRenew: data.auto_renew !== false,
    configured: true,
    notes: (data.notes ?? null) as string | null,
  };
}

/** Pessoas da empresa por tipo de cobrança (completo, projeto, portal). */
export async function countMembers(db: Db, orgId: string) {
  const [{ data: members }, { data: perms }, { data: mods }] = await Promise.all([
    db.from("organization_members").select("user_id, role, status").eq("organization_id", orgId),
    db.from("user_module_permissions").select("user_id, module_id, can_access").eq("organization_id", orgId),
    db.from("modules").select("id, code"),
  ]);
  const code = new Map<string, string>(((mods ?? []) as any[]).map((m) => [m.id, m.code]));
  const out = { full: 0, project: 0, portal: 0 };
  const kindOf = new Map<string, string>();
  for (const m of (members ?? []) as any[]) {
    if (m.status !== "active") continue;
    const modules = ((perms ?? []) as any[])
      .filter((p) => p.user_id === m.user_id && p.can_access)
      .map((p) => code.get(p.module_id) ?? "");
    const k = memberKind({ role: m.role ?? "user", modules });
    kindOf.set(m.user_id, k);
    if (k === "completo") out.full++;
    else if (k === "projeto") out.project++;
    else out.portal++;
  }
  return { ...out, kindOf };
}

async function headCount(db: Db, table: string, orgId: string, extra?: (q: any) => any) {
  let q = db.from(table).select("id", { count: "exact", head: true }).eq("organization_id", orgId);
  if (extra) q = extra(q);
  const { count, error } = await q;
  return error ? null : (count ?? 0);
}

export const getMyBilling = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const orgId = data.organizationId;
    const { data: pa } = await db.from("platform_admins").select("user_id").eq("user_id", context.userId).maybeSingle();
    if (!pa) {
      const { data: m } = await db
        .from("organization_members").select("role")
        .eq("organization_id", orgId).eq("user_id", context.userId).eq("status", "active").maybeSingle();
      if (!m || m.role !== "org_admin") throw new Error("Só o administrador da empresa vê a assinatura.");
    }

    const [{ data: org }, { data: subs }, terms, people, ai, usageRes, pkgRes, events, leads, projects, forms, pipelines, clients, prices] =
      await Promise.all([
        db.from("organizations").select("*").eq("id", orgId).single(),
        db.from("subscriptions").select("*").eq("organization_id", orgId).order("updated_at", { ascending: false }).limit(1),
        readTerms(db, orgId),
        countMembers(db, orgId),
        readAiPlan(db, orgId),
        db.from("organization_usage").select("storage_mb, database_mb, measured_at").eq("organization_id", orgId).order("measured_at", { ascending: false }).limit(1),
        db.from("storage_packages").select("*").eq("active", true).order("sort_order"),
        db.from("billing_events").select("event, processed_at, due_date, payment_id").eq("organization_id", orgId).order("processed_at", { ascending: false }).limit(60),
        headCount(db, "leads", orgId),
        headCount(db, "projects", orgId, (q) => q.not("status", "in", "(concluido,cancelado,arquivado)")),
        headCount(db, "forms", orgId),
        headCount(db, "pipelines", orgId),
        headCount(db, "clients", orgId),
        loadPriceTable(db),
      ]);
    const sub = ((subs ?? []) as any[])[0] ?? null;

    // Core AI ligado na empresa?
    const { data: aiMod } = await db.from("modules").select("id").eq("code", "core_ai").maybeSingle();
    let aiEnabled = !aiMod && orgId === "bb176c8f-59db-4d67-89ba-9ef29767ae29";
    if (aiMod) {
      const { data: om } = await db.from("organization_modules").select("enabled").eq("organization_id", orgId).eq("module_id", aiMod.id).maybeSingle();
      aiEnabled = !!om?.enabled;
    }
    const aiPlan = aiEnabled && ai ? { quota: ai.quota, price: ai.price, active: ai.active, freeUntil: ai.freeUntil ?? null } : null;

    const cycle = sub?.billing_cycle === "anual" || sub?.billing_cycle === "YEARLY" ? "anual" : "mensal";
    const today = todayBR();
    const bill = computeBill({
      full: people.full,
      project: people.project,
      portal: people.portal,
      cycle,
      terms: terms.configured ? terms : null,
      ai: aiPlan,
      today,
      prices,
    });

    const pkgs: StoragePackage[] =
      !pkgRes.error && pkgRes.data?.length
        ? (pkgRes.data as any[]).map((p) => ({
            code: p.code, name: p.name, database_mb: Number(p.database_mb), storage_mb: Number(p.storage_mb),
            monthly_price: p.monthly_price === null ? null : Number(p.monthly_price), is_base: !!p.is_base, sort_order: Number(p.sort_order ?? 0),
          }))
        : DEFAULT_PACKAGES;
    const lim = orgLimits(pkgs, org?.storage_package ?? null);
    const usage = ((usageRes.data ?? []) as any[])[0] ?? null;

    // faturas: uma linha por cobrança (último evento de cada pagamento)
    const byPayment = new Map<string, { due: string | null; event: string; at: string }>();
    for (const e of ((events.error ? [] : events.data) ?? []) as any[]) {
      const key = e.payment_id ?? e.due_date ?? e.processed_at;
      if (!byPayment.has(key)) byPayment.set(key, { due: e.due_date ?? null, event: e.event, at: e.processed_at });
    }

    const viaAsaas = !!sub?.asaas_subscription_id;
    return {
      prices,
      today,
      org: { name: org?.name as string, status: (org?.status ?? "active") as string, trialEndsAt: (org?.trial_expires_at ?? null) as string | null },
      plan: {
        name: (sub?.plan ?? null) as string | null,
        status: (sub?.billing_status ?? sub?.status ?? null) as string | null,
        cycle,
        viaAsaas,
        periodEnd: (sub?.current_period_end ?? null) as string | null,
        lastPaymentAt: (sub?.last_payment_at ?? null) as string | null,
        invoiceUrl: (sub?.last_invoice_url ?? null) as string | null,
        autoRenew: terms.autoRenew,
        contract: terms.configured,
        startedAt: (sub?.started_at ?? sub?.created_at ?? org?.created_at ?? null) as string | null,
      },
      people: { full: people.full, project: people.project, portal: people.portal },
      bill,
      terms: { fixedPrice: terms.fixedPrice, includedUsers: terms.includedUsers, userCap: terms.userCap },
      ai: aiEnabled
        ? { enabled: true, quota: ai?.quota ?? 50, used: ai?.used ?? 0, active: ai?.active ?? true, freeUntil: ai?.freeUntil ?? null, price: ai?.price ?? 0 }
        : { enabled: false, quota: 0, used: 0, active: false, freeUntil: null, price: 0 },
      usage: {
        databaseMb: Number(usage?.database_mb ?? 0),
        databaseLimitMb: lim.database_mb,
        storageMb: Number(usage?.storage_mb ?? 0),
        storageLimitMb: lim.storage_mb,
        measuredAt: (usage?.measured_at ?? null) as string | null,
        leads, projects, forms, pipelines, clients,
      },
      invoices: [...byPayment.values()].slice(0, 24),
    };
  });

export type MyBilling = Awaited<ReturnType<typeof getMyBilling>>;
