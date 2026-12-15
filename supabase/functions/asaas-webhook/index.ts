import { createClient } from "npm:@supabase/supabase-js@2.89.0";
import { timingSafeEqual } from "node:crypto";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
// Remove espaços e aspas de cópia sem alterar o conteúdo interno.
function setting(value = "") {
  const s = value.trim();
  return s.replace(/^(['"])(.*)\1$/, "$2").trim();
}

const token = setting(Deno.env.get("ASAAS_WEBHOOK_TOKEN"));
const key = setting(Deno.env.get("ASAAS_API_KEY"));
const env = key.startsWith("$aact_prod_") ? "production" : key.startsWith("$aact_hmlg_") ? "sandbox" : null;
const configured = !!env && !!token && token !== key;

// Somente códigos fixos nos logs internos. Nenhum dado de credencial na resposta.
if (!token) console.error("CORE_BILLING_WEBHOOK_REQUIRED");
if (!key) console.error("CORE_BILLING_API_REQUIRED");
else if (!env) console.error("CORE_BILLING_API_FORMAT");
if (token && token === key) console.error("CORE_BILLING_REUSED_CREDENTIAL");

function valid(value: string) {
  const encoder = new TextEncoder();
  const a = encoder.encode(token),
    b = encoder.encode(value);
  return a.length === b.length && timingSafeEqual(a, b);
}

Deno.serve(async (req) => {
  if (req.method === "POST" && !req.headers.has("asaas-access-token")) return new Response(null, { status: 401 });
  if (!configured) return new Response("Not configured", { status: 503, headers: { "Cache-Control": "no-store" } });
  if (req.method === "GET") return Response.json({ ok: true });
  if (req.method !== "POST") return new Response(null, { status: 405 });
  if (!valid(req.headers.get("asaas-access-token") ?? "")) return new Response(null, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body?.id || typeof body.id !== "string" || typeof body.event !== "string")
    return new Response(null, { status: 400 });
  const payment = body.event.startsWith("PAYMENT_");
  const obj = payment ? body.payment : body.subscription;
  const sid = payment ? obj?.subscription : obj?.id;
  // A mesma conta Asaas pode receber cobranças avulsas de outros serviços.
  if (!sid || typeof sid !== "string") return new Response("ok");
  try {
    const { data, error } = await db.rpc("core_asaas_event", {
      p_env: env,
      p_event_id: body.id,
      p_event: body.event,
      p_sub: sid,
      p_customer: obj.customer ?? null,
      p_payment: payment ? obj.id : null,
      p_due: payment ? (obj.dueDate ?? null) : null,
      p_amount: payment ? (obj.value ?? null) : null,
    });
    if (error || data === "retry") return new Response(null, { status: 503 });
    if (data === "unknown" && /^[a-f0-9-]{36}$/i.test(obj.externalReference ?? "")) {
      // O primeiro evento pode chegar antes do retorno do POST /subscriptions.
      const pending = await db
        .from("billing_checkouts")
        .select("state")
        .eq("organization_id", obj.externalReference)
        .eq("environment", env)
        .eq("state", "creating")
        .maybeSingle();
      if (pending.error || pending.data) return new Response(null, { status: 503 });
    }
    if (data === "mismatch") console.warn("Asaas: divergência de cliente ou valor", body.id);
    return new Response("ok");
  } catch {
    return new Response(null, { status: 503 });
  }
});
