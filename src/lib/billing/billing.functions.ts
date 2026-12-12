import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PLANS, todayBR, validDocument, type BillingCycle } from "./plans";

/**
 * Assinatura do Core pelo Asaas: status da cobrança da empresa e início da assinatura.
 * Lê e grava com a chave de serviço depois de conferir que a pessoa é administradora da
 * empresa (o teste vencido bloqueia as leituras comuns pela RLS, e a tela de assinar
 * precisa funcionar justamente nessa hora).
 */

const ADMIN_ROLES = ["org_admin", "super_admin"];

async function adminClient() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

async function membership(db: any, organizationId: string, userId: string) {
  const { data } = await db
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data || (data.status && data.status !== "active")) return null;
  return { role: data.role as string, isAdmin: ADMIN_ROLES.includes(data.role) };
}

const SUB_COLS =
  "id, user_id, plan, status, price_monthly, current_period_end, billing_cycle, billing_status, asaas_customer_id, asaas_subscription_id, last_invoice_url, last_payment_at, billing_email, billing_document";

export const getBillingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminClient();
    const me = await membership(db, data.organizationId, context.userId);
    if (!me) throw new Error("Você não faz parte desta empresa.");
    const { asaasConfigured, asaasEnvironment } = await import("./asaas.server");
    const { data: org } = await db
      .from("organizations")
      .select("id, name, status, trial_expires_at")
      .eq("id", data.organizationId)
      .maybeSingle();
    let sub: any = null;
    const res = await db.from("subscriptions").select(SUB_COLS).eq("organization_id", data.organizationId).maybeSingle();
    if (!res.error) sub = res.data;
    else {
      // Antes da migração 41 as colunas de cobrança não existem.
      const old = await db.from("subscriptions").select("id, plan, status, current_period_end").eq("organization_id", data.organizationId).maybeSingle();
      sub = old.data ?? null;
    }
    return {
      configured: asaasConfigured() && !res.error,
      migrationMissing: !!res.error,
      environment: asaasEnvironment(),
      isAdmin: me.isAdmin,
      org: org ? { name: org.name as string, status: org.status as string, trialExpiresAt: (org.trial_expires_at as string | null) ?? null } : null,
      subscription: sub
        ? {
            plan: sub.plan as string | null,
            status: sub.status as string | null,
            cycle: (sub.billing_cycle ?? null) as BillingCycle | null,
            billingStatus: (sub.billing_status ?? null) as string | null,
            periodEnd: (sub.current_period_end ?? null) as string | null,
            invoiceUrl: me.isAdmin ? ((sub.last_invoice_url ?? null) as string | null) : null,
            lastPaymentAt: (sub.last_payment_at ?? null) as string | null,
            email: me.isAdmin ? ((sub.billing_email ?? null) as string | null) : null,
            hasDocument: !!sub.billing_document,
          }
        : null,
    };
  });

export const startSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        cycle: z.enum(["mensal", "anual"]),
        method: z.enum(["PIX","BOLETO"]).default("PIX"),
        name: z.string().trim().min(3).max(120),
        document: z.string().trim().min(11).max(20),
        email: z.string().trim().email().max(160),
        phone: z.string().trim().max(30).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await adminClient();
    const me = await membership(db, data.organizationId, context.userId);
    if (!me?.isAdmin) throw new Error("Só o administrador da empresa pode contratar a assinatura.");
    const doc = validDocument(data.document);
    if (!doc) throw new Error("CPF ou CNPJ inválido. Confira os números.");

    const { data: org } = await db.from("organizations").select("id, name, status").eq("id", data.organizationId).maybeSingle();
    if (!org) throw new Error("Empresa não encontrada.");
    if (org.status === "suspended") throw new Error("O acesso desta empresa está suspenso. Fale com o suporte do Core pelo WhatsApp.");

    const { asaas, AsaasError, asaasEnvironment } = await import("./asaas.server");
    if(asaasEnvironment() !== "sandbox" && process.env.CORE_BILLING_LIVE !== "true") throw new Error("Cobranças de produção ainda não autorizadas.");
    const plan = PLANS[data.cycle as BillingCycle];

    const subRes = await db.from("subscriptions").select(SUB_COLS).eq("organization_id", org.id).maybeSingle();
    if (subRes.error) throw new Error("Falta rodar a migração 41 (assinatura) no banco do Core.");
    let sub = subRes.data as any;

    // Já pagando no mesmo ciclo: nada a criar.
    if (sub?.asaas_subscription_id && sub.billing_status === "ativo" && sub.billing_cycle === data.cycle) {
      return { already: true as const, invoiceUrl: sub.last_invoice_url as string | null };
    }

    // Assinatura paga em outro ciclo: a troca (mensal ↔ anual) é feita pelo suporte, para não cobrar duas vezes.
    if (sub?.asaas_subscription_id && sub.billing_status === "ativo") {
      throw new Error("Sua assinatura já está ativa. Para trocar entre mensal e anual, fale com o suporte do Core pelo WhatsApp.");
    }

    // Fatura em aberto no mesmo ciclo: devolve a mesma (sem criar outra assinatura).
    if (sub?.asaas_subscription_id && sub.billing_status === "pendente" && sub.billing_cycle === data.cycle) {
      const list = await asaas<{ data: { invoiceUrl: string; status: string }[] }>(
        `/subscriptions/${sub.asaas_subscription_id}/payments?limit=5`,
      ).catch(() => null);
      const open = list?.data?.find((p) => p.status === "PENDING" || p.status === "OVERDUE");
      if (open?.invoiceUrl) return { already: false as const, invoiceUrl: open.invoiceUrl };
    }

    // Fatura antiga sem pagar (outro ciclo), atrasada ou cancelada: encerra a antiga no Asaas antes de criar a nova.
    if (sub?.asaas_subscription_id) {
      throw new Error("Existe uma assinatura anterior. Regularize a cobrança existente antes de contratar outra.");
    }

    try {
      // Cliente no Asaas (um por empresa).
      let customerId = sub?.asaas_customer_id as string | null;
      const customerBody = {
        name: data.name,
        cpfCnpj: doc,
        email: data.email,
        mobilePhone: data.phone?.replace(/\D/g, "") || undefined,
        externalReference: org.id,
        company: org.name,
      };
      if (customerId) await asaas(`/customers/${customerId}`, { method: "PUT", body: customerBody });
      else customerId = (await asaas<{ id: string }>("/customers", { method: "POST", body: customerBody })).id;

      // Assinatura: "UNDEFINED" deixa a pessoa escolher Pix, boleto ou cartão na fatura; pago no
      // cartão, as próximas cobranças passam a ser automáticas no mesmo cartão.
      const created = await asaas<{ id: string }>("/subscriptions", {
        method: "POST",
        body: {
          customer: customerId,
          billingType: data.method,
          value: plan.price,
          nextDueDate: todayBR(),
          cycle: plan.asaasCycle,
          description: `Core · ${plan.name}`,
          externalReference: org.id,
        },
      });
      const payments = await asaas<{ data: { invoiceUrl: string }[] }>(`/subscriptions/${created.id}/payments?limit=1`);
      const invoiceUrl = payments?.data?.[0]?.invoiceUrl ?? null;

      const fields = {
        asaas_customer_id: customerId,
        asaas_subscription_id: created.id,
        billing_cycle: data.cycle,
        billing_status: "pendente",
        last_invoice_url: invoiceUrl,
        billing_document: doc,
        billing_email: data.email,
      };
      if (sub) {
        const { error } = await db.from("subscriptions").update(fields).eq("id", sub.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await db.from("subscriptions").insert({
          ...fields,
          user_id: context.userId,
          organization_id: org.id,
          account_name: org.name,
          plan: org.status === "trial" ? "teste_14_dias" : `core_${data.cycle}`,
          status: org.status === "trial" ? "trial" : "ativo",
          price_monthly: 0,
          capabilities: ["hub", "comercial", "operacao", "configuracoes"],
        });
        if (error) throw new Error(error.message);
      }
      return { already: false as const, invoiceUrl };
    } catch (e) {
      if (e instanceof AsaasError) throw new Error(`Não foi possível criar a cobrança: ${e.message}`);
      throw e;
    }
  });

export const getTransparentPayment = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((d:unknown)=>z.object({organizationId:z.string().uuid()}).parse(d))
  .handler(async ({data,context})=>{
    const db=await adminClient();
    if(!(await membership(db,data.organizationId,context.userId))?.isAdmin)throw new Error("Acesso restrito ao administrador.");
    const {data:sub,error}=await db.from("subscriptions").select("asaas_subscription_id,asaas_customer_id").eq("organization_id",data.organizationId).maybeSingle();
    if(error)throw new Error("Não foi possível consultar a assinatura.");
    if(!sub?.asaas_subscription_id)return null;
    const {asaas}=await import("./asaas.server");
    const list=await asaas<{data:{id:string;customer:string;status:string;billingType:string;value:number;dueDate:string}[]}>(`/subscriptions/${encodeURIComponent(sub.asaas_subscription_id)}/payments?limit=100`);
    const p=list.data.filter(p=>p.customer===sub.asaas_customer_id&&["PENDING","OVERDUE"].includes(p.status)).sort((a,b)=>a.dueDate.localeCompare(b.dueDate))[0];
    if(!p)return null;
    const pix=p.billingType==="PIX"?await asaas<{encodedImage:string;payload:string;expirationDate:string}>(`/payments/${p.id}/pixQrCode`):null;
    const boleto=p.billingType==="BOLETO"?await asaas<{identificationField:string;barCode:string}>(`/payments/${p.id}/identificationField`):null;
    return {id:p.id,value:p.value,dueDate:p.dueDate,method:p.billingType,pix,boleto};
  });
