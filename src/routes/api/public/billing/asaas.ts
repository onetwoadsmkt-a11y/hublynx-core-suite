import { createFileRoute } from "@tanstack/react-router";
import { billingUpdateFor, PLANS, type BillingCycle } from "@/lib/billing/plans";

/**
 * Webhook do Asaas (Configurações › Integrações › Webhooks no Asaas):
 * URL https://core.hublynx.com.br/api/public/billing/asaas, token = segredo ASAAS_WEBHOOK_TOKEN.
 * Cada aviso é gravado em billing_events (id único = nunca aplicado duas vezes) e atualiza a
 * assinatura da empresa; pagamento confirmado libera a empresa que estava em teste.
 */

function sameToken(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const Route = createFileRoute("/api/public/billing/asaas")({
  server: {
    handlers: {
      GET: async () => new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } }),
      POST: async ({ request }) => {
        const expected = process.env.ASAAS_WEBHOOK_TOKEN;
        if (!expected) return new Response("Webhook not configured", { status: 503 });
        const got = request.headers.get("asaas-access-token") ?? "";
        if (!sameToken(got, expected)) return new Response("Unauthorized", { status: 401 });

        let body: any;
        try {
          body = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        const eventId = String(body?.id ?? "");
        const event = String(body?.event ?? "");
        if (!eventId || !event) return new Response("Missing id/event", { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as any;
        const payment = body.payment ?? null;
        const subscriptionId: string | null = payment?.subscription ?? body.subscription?.id ?? null;

        // Acha a empresa pela assinatura do Asaas (ou pela referência externa = id da empresa).
        let sub: any = null;
        if (subscriptionId) {
          const { data } = await db.from("subscriptions").select("id, organization_id, billing_cycle, plan, status").eq("asaas_subscription_id", subscriptionId).maybeSingle();
          sub = data;
        }
        const ref = payment?.externalReference ?? body.subscription?.externalReference ?? null;
        if (!sub && ref && /^[0-9a-f-]{36}$/i.test(ref)) {
          const { data } = await db.from("subscriptions").select("id, organization_id, billing_cycle, plan, status").eq("organization_id", ref).maybeSingle();
          sub = data;
        }

        const { error: insertError } = await db.from("billing_events").insert({
          provider: "asaas",
          event_id: eventId,
          event,
          payment_id: payment?.id ?? null,
          asaas_subscription_id: subscriptionId,
          organization_id: sub?.organization_id ?? null,
          payload: body,
        });
        if (insertError) {
          // Já recebido antes (o Asaas reenvia): responde 200 sem aplicar de novo.
          if (insertError.code === "23505") return new Response("ok (duplicado)", { status: 200 });
          console.error("[billing] falha ao gravar evento", insertError.message);
          return new Response("Storage error", { status: 500 });
        }

        let note: string | null = null;
        try {
          if (!sub) note = "assinatura não encontrada";
          else {
            const cycle: BillingCycle = sub.billing_cycle === "anual" ? "anual" : "mensal";
            const upd = billingUpdateFor(event, payment, cycle);
            if (upd) {
              const { paid, ...fields } = upd;
              const patch: Record<string, unknown> = { ...fields };
              if (paid) {
                patch.status = "ativo";
                patch.plan = `core_${cycle}`;
                patch.price_monthly = PLANS[cycle].monthly;
                patch.last_payment_at = new Date().toISOString();
              }
              const { error } = await db.from("subscriptions").update(patch).eq("id", sub.id);
              if (error) throw new Error(error.message);
              // Pagou: a empresa em teste vira ativa (a chave de serviço pode mudar o teste).
              if (paid && sub.organization_id) {
                await db.from("organizations").update({ status: "active" }).eq("id", sub.organization_id).eq("status", "trial");
              }
            }
          }
        } catch (e) {
          note = (e as Error).message;
          console.error("[billing] falha ao aplicar evento", event, note);
        }
        await db.from("billing_events").update({ processed_at: new Date().toISOString(), error: note }).eq("provider", "asaas").eq("event_id", eventId);
        return new Response("ok", { status: 200 });
      },
    },
  },
});
