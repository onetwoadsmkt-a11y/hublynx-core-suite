import { createClient } from "npm:@supabase/supabase-js@2.89.0";
import { PLANS, todayBR, validDocument } from "../_shared/core-plans.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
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
const enabled = configured && (env === "sandbox" || Deno.env.get("CORE_BILLING_LIVE") === "true");
const base = env === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";

function fail(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
async function api(path: string, body?: object, verb?: string) {
  const response = await fetch(base + path, {
    method: verb ?? (body ? "POST" : "GET"),
    headers: { access_token: key, "User-Agent": "CoreSuite/1.0", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Asaas " + response.status);
  return await response.json();
}

async function payment(sid: string, customer: string) {
  const list = await api("/subscriptions/" + encodeURIComponent(sid) + "/payments?limit=100");
  const p = list.data
    .filter(
      (row: any) =>
        row.customer === customer && row.subscription === sid && ["PENDING", "OVERDUE"].includes(row.status),
    )
    .sort((a: any, b: any) => a.dueDate.localeCompare(b.dueDate))[0];
  if (!p) return null;
  const path = "/payments/" + encodeURIComponent(p.id);
  const pix = p.billingType === "PIX" ? await api(path + "/pixQrCode") : null;
  const boleto = p.billingType === "BOLETO" ? await api(path + "/identificationField") : null;
  return {
    id: p.id,
    value: p.value,
    dueDate: p.dueDate,
    method: p.billingType,
    pix: pix && { encodedImage: pix.encodedImage, payload: pix.payload, expirationDate: pix.expirationDate },
    boleto: boleto && { identificationField: boleto.identificationField },
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return fail("Método inválido.", 405);
  const jwt = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!jwt) return fail("Sessão necessária.", 401);
  try {
    const auth = await db.auth.getUser(jwt);
    if (auth.error || !auth.data.user) return fail("Sessão inválida.", 401);
    const uid = auth.data.user.id;
    const input = await req.json().catch(() => null);
    const id = input?.organizationId;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return fail("Empresa inválida.");
    const member = await db
      .from("organization_members")
      .select("role,status")
      .eq("organization_id", id)
      .eq("user_id", uid)
      .eq("status", "active")
      .maybeSingle();
    if (member.error || !member.data) return fail("Acesso restrito.", 403);
    const isAdmin = ["org_admin", "super_admin"].includes(member.data.role);
    const [org, sub, checkout] = await Promise.all([
      db.from("organizations").select("name,status").eq("id", id).single(),
      db
        .from("subscriptions")
        .select(
          "id,status,plan,current_period_end,billing_cycle,billing_status,last_payment_at,asaas_subscription_id",
        )
        .eq("organization_id", id)
        .maybeSingle(),
      db
        .from("billing_checkouts")
        .select("environment,cycle,state,customer_id,subscription_id")
        .eq("organization_id", id)
        .eq("environment", env ?? "production")
        .maybeSingle(),
    ]);
    if (org.error || sub.error || checkout.error) return fail("Erro ao consultar assinatura.", 503);
    const s = sub.data,
      c = checkout.data;
    if (input.action === "status") {
      const sandbox = env === "sandbox" && c?.environment === "sandbox" && c.state === "linked";
      let simulatedPaid = false;
      if (sandbox) {
        const confirmed = await db
          .from("billing_events")
          .select("event_id")
          .eq("organization_id", id)
          .eq("asaas_subscription_id", c.subscription_id)
          .in("event", ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"])
          .limit(1);
        simulatedPaid = !!confirmed.data?.length;
      }
      return Response.json({
        isAdmin,
        configured,
        enabled: enabled && !c && org.data.status === "trial" && (!s || s.status === "trial"),
        migrationMissing: false,
        environment: env === "production" ? "produção" : env,
        org: { ...org.data, trialExpiresAt: org.data.status === "trial" ? (s?.current_period_end ?? null) : null },
        subscription:
          s || sandbox
            ? {
                plan: s?.plan,
                status: s?.status,
                cycle: sandbox ? c?.cycle : s?.billing_cycle,
                billingStatus: sandbox ? (simulatedPaid ? "ativo" : "pendente") : s?.billing_status,
                periodEnd: s?.current_period_end,
                lastPaymentAt: s?.last_payment_at,
                email: null,
              }
            : null,
      });
    }
    if (!isAdmin) return fail("Somente o administrador pode gerenciar a cobrança.", 403);
    if (!configured || !env) return fail("Configuração do Asaas incompleta.", 503);
    if(input.action==="sync-package"){
      if(!enabled || !c || c.state!=="linked" || c.cycle!=="mensal" || !c.subscription_id || (env==="production" && s?.asaas_subscription_id!==c.subscription_id))return fail("Assinatura indisponível.",409);
      const pending=await db.from("core_package_pending").select("*").eq("organization_id",id).eq("actor",uid).single();
      const row=pending.data;
      if(!row||row.revision!==input.revision||Number(row.monthly)!==input.amount)return fail("Revise o valor.",409);
      const sid=encodeURIComponent(c.subscription_id);
      const existing=await api("/subscriptions/"+sid);
      if(existing.customer!==c.customer_id||existing.cycle!=="MONTHLY"||existing.status!=="ACTIVE")return fail("Confira a assinatura.",409);
      if(Number(existing.value)!==Number(row.monthly)){
        const updated=await api("/subscriptions/"+sid,{value:Number(row.monthly),updatePendingPayments:false,description:"Core Suite · "+row.config.tier},"PUT");
        if(updated.id!==c.subscription_id||Number(updated.value)!==Number(row.monthly))return fail("Verifique o valor.",409);
      }
      const finished=await db.rpc("core_configure_pack",{org:id,actor_id:uid,desired:row.config,expected:row.revision,amount:Number(row.monthly),finish:true});
      if(finished.error||finished.data!=="ok")return fail("Sincronização pendente.",409);
      return Response.json({ok:true});
    }
    if (input.action === "payment") {
      if (!c || c.environment !== env || c.state !== "linked") return Response.json({ payment: null });
      return Response.json({ payment: await payment(c.subscription_id, c.customer_id) });
    }
    if (input.action !== "start") return fail("Ação inválida.");
    if (!enabled) return fail("Cobrança de produção desativada.", 403);
    if (org.data.status !== "trial" || (s && s.status !== "trial"))
      return fail("Contrato existente ou empresa indisponível. Contate o suporte.", 409);
    if (s?.asaas_subscription_id || c)
      return fail("Já existe uma solicitação. Atualize a página ou contate o suporte.", 409);
    const { cycle, method, name, document, email, phone } = input;
    if (
      (cycle !== "mensal" && cycle !== "anual") ||
      !["PIX", "BOLETO"].includes(method) ||
      typeof name !== "string" ||
      name.trim().length < 3 ||
      name.length > 120 ||
      typeof email !== "string" ||
      email.length > 160 ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof document !== "string" ||
      document.length > 20 ||
      (phone != null && (typeof phone !== "string" || phone.length > 30))
    )
      return fail("Dados inválidos.");
    const cpfCnpj = validDocument(document);
    if (!cpfCnpj) return fail("CPF ou CNPJ inválido.");
    const {data:pkg,error:packError}=await db.from("core_packages").select("*").eq("organization_id",id).maybeSingle();
    if(packError||!pkg||cycle!=="mensal"||input.expectedPrice!==Number(pkg.monthly)||input.revision!==pkg.revision)return fail("Selecione e confirme o plano antes de pagar.",409);
    const plan={...PLANS.mensal,price:Number(pkg.monthly),name:"Core "+pkg.config.tier};
    // A chave primária reserva o checkout antes de qualquer chamada externa.
    const lock = await db.from("billing_checkouts").insert({ organization_id: id, environment: env, cycle,core_revision:pkg.revision,core_amount:plan.price });
    if (lock.error) return fail("Solicitação já em processamento ou indisponível.", 409);
    let external = false;
    try {
      if (!s && env === "production") {
        const trial = await db
          .from("subscriptions")
          .insert({
            organization_id: id,
            user_id: uid,
            account_name: org.data.name,
            status: "trial",
            plan: "teste_14_dias",
            price_monthly: 0,
            capabilities: ["hub", "comercial", "operacao", "configuracoes"],
          })
          .select("id")
          .single();
        if (trial.error) throw trial.error;
      }
      const customer = await api("/customers", {
        name: name.trim(),
        cpfCnpj,
        email,
        mobilePhone: phone?.replace(/\D/g, "") || undefined,
        externalReference: id,
      });
      if (!customer.id) throw new Error("Customer missing");
      const reserve = await db
        .from("billing_checkouts")
        .update({ customer_id: customer.id })
        .eq("organization_id", id)
        .eq("environment", env ?? "production")
        .select()
        .single();
      if (reserve.error) throw reserve.error;
      external = true;
      const created = await api("/subscriptions", {
        customer: customer.id,
        billingType: method,
        value: plan.price,
        nextDueDate: todayBR(),
        cycle: plan.asaasCycle,
        description: "Core · " + plan.name,
        externalReference: id,
      });
      if (!created.id) throw new Error("Subscription missing");
      const saved = await db
        .from("billing_checkouts")
        .update({ subscription_id: created.id })
        .eq("organization_id", id)
        .eq("environment", env ?? "production")
        .select()
        .single();
      if (saved.error) throw saved.error;
      const done = await db.rpc("core_link_asaas", { p_org: id, p_env: env, p_subscription: created.id });
      if (done.error) throw done.error;
      return Response.json({ started: true });
    } catch {
      // Uma resposta incerta do Asaas exige conciliação antes de tentar cobrar novamente.
      if (external)
        await db
          .from("billing_checkouts")
          .update({ state: "review" })
          .eq("organization_id", id)
          .eq("environment", env ?? "production");
      else
        await db
          .from("billing_checkouts")
          .delete()
          .eq("organization_id", id)
          .eq("environment", env ?? "production")
          .eq("state", "creating");
      return fail(
        external
          ? "Solicitação em análise. Contate o suporte antes de repetir."
          : "Confira o cadastro e tente novamente.",
        502,
      );
    }
  } catch {
    return fail("Não foi possível consultar o serviço de cobrança.", 503);
  }
});
