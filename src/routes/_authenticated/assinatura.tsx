import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, CreditCard, Loader2, QrCode, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useWorkspace } from "@/hooks/useWorkspace";
import { getBillingStatus, startSubscription, getTransparentPayment } from "@/lib/billing/billing.functions";
import { brl, PLAN_FEATURES, PLANS, validDocument, type BillingCycle } from "@/lib/billing/plans";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/assinatura")({
  head: () => ({ meta: [{ title: "Assinatura — Core" }] }),
  component: SubscriptionPage,
});

const WHATSAPP = "https://wa.me/5512982618659?text=" + encodeURIComponent("Olá! Preciso de ajuda com a assinatura do Core.");

const fmtDate = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00-03:00` : iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR");
};
const daysLeft = (iso?: string | null) => (iso ? Math.ceil((Date.parse(iso) - Date.now()) / 86400000) : null);

function SubscriptionPage() {
  const { activeOrganization } = useWorkspace();
  const orgId = activeOrganization?.id ?? null;
  const statusFn = useServerFn(getBillingStatus);
  const startFn = useServerFn(startSubscription);
  const paymentFn=useServerFn(getTransparentPayment);
  const [method,setMethod]=useState<"PIX"|"BOLETO">("PIX");
  const [cycle, setCycle] = useState<BillingCycle>("anual");
  const [form, setForm] = useState({ name: "", document: "", email: "", phone: "" });
  const [startedOrg, setStartedOrg] = useState<string | null>(null);
  const invoice = !!orgId && startedOrg === orgId;

  const q = useQuery({
    queryKey: ["billing-status", orgId],
    enabled: !!orgId,
    queryFn: () => statusFn({ data: { organizationId: orgId! } }),
    // Depois de abrir a fatura, confere a cada 10 s se o pagamento já entrou.
    refetchInterval: (query) => {
      const s = query.state.data?.subscription?.billingStatus;
      return (s==="pendente" || s==="atrasado") && s !== "ativo" ? 10_000 : false;
    },
  });
  const st = q.data;
  const payment=useQuery({queryKey:["transparent-payment",orgId],queryFn:()=>paymentFn({data:{organizationId:orgId!}}),enabled:!!orgId&&!!st?.isAdmin&&!!st?.configured&&!!st?.subscription&&["pendente","atrasado"].includes(st.subscription.billingStatus??""),retry:false});

  useEffect(() => {
    if (st?.org && !form.name) setForm((f) => ({ ...f, name: st.org!.name, email: st.subscription?.email ?? f.email }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.org?.name]);

  useEffect(() => {
    if (st?.subscription?.cycle) setCycle(st.subscription.cycle);
  }, [st?.subscription?.cycle]);

  const paidNow = !!invoice && st?.subscription?.billingStatus === "ativo";
  useEffect(() => {
    if (paidNow) toast.success(st?.environment==="sandbox" ? "Pagamento simulado. O acesso real permanece inalterado." : "Pagamento confirmado! Sua assinatura do Core está ativa.");
  }, [paidNow, st?.environment]);

  const start = useMutation({
    mutationFn: () => startFn({ data: { organizationId: orgId!, cycle, method, ...form, phone: form.phone || undefined } }),
    onSuccess: () => {
      setStartedOrg(orgId!);
      q.refetch();
      payment.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!orgId) return <p className="p-6 text-sm text-muted-foreground">Escolha uma empresa.</p>;
  if (q.isLoading) return <p className="p-6 text-sm text-muted-foreground" role="status">Carregando assinatura…</p>;
  if (q.isError) return <p className="p-6 text-sm text-destructive">Não foi possível carregar a assinatura: {(q.error as Error).message}</p>;
  if (!st) return null;

  const sub = st.subscription;
  // Empresa ativa sem cobrança pelo Asaas = contrato feito direto com a Hublynx.
  const manual = st.org?.status === "active" && !sub?.billingStatus;
  const billing = manual ? "ativo" : sub?.billingStatus ?? null;
  const trial = st.org?.status === "trial" && billing !== "ativo";
  const left = daysLeft(st.org?.trialExpiresAt);
  const docOk = !!validDocument(form.document);
  const canSubmit = st.isAdmin && st.enabled && form.name.trim().length >= 3 && docOk && /\S+@\S+\.\S+/.test(form.email);


  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold">Assinatura do Core</h1>
        <p className="text-sm text-muted-foreground">{st.org?.name}</p>
      </div>

      {/* Situação atual */}
      <StatusCard trial={trial} left={left} billing={billing} periodEnd={sub?.periodEnd ?? null} cycle={sub?.cycle ?? null} paidNow={paidNow} manual={manual} />

      {st.isAdmin && (billing==="pendente"||billing==="atrasado") && <div className="rounded-2xl border p-5 space-y-3"><h2 className="text-lg font-bold">Checkout Core Suite</h2>{payment.isFetching?<p>Consultando pagamento…</p>:payment.isError?<p>Não foi possível consultar a cobrança. Tente novamente.</p>:payment.data?<><p className="text-2xl font-bold">{brl(payment.data.value)}</p><p>Vencimento: {fmtDate(payment.data.dueDate)}</p>{payment.data.pix?<><img alt="QR Code Pix" className="w-48 h-48 bg-white p-2" src={"data:image/png;base64,"+payment.data.pix.encodedImage}/><Input readOnly value={payment.data.pix.payload}/><Button onClick={()=>navigator.clipboard.writeText(payment.data!.pix!.payload).then(()=>toast.success("Pix copiado")).catch(()=>toast.error("Não foi possível copiar"))}>Copiar Pix</Button></>:payment.data.boleto?<><Input readOnly value={payment.data.boleto.identificationField}/><Button onClick={()=>navigator.clipboard.writeText(payment.data!.boleto!.identificationField).then(()=>toast.success("Linha digitável copiada")).catch(()=>toast.error("Não foi possível copiar"))}>Copiar linha digitável</Button></>:<p>Cobrança antiga sem método compatível. Contate o suporte.</p>}</>:<p>Nenhuma cobrança disponível no momento.</p>}<Button variant="outline" onClick={()=>{payment.refetch();q.refetch();}}>Atualizar pagamento</Button><p className="text-xs text-muted-foreground">Pagamento processado pelo Asaas. A confirmação é automática.</p></div>}

      {st.environment === "sandbox" && <p role="status" className="rounded-md bg-amber-50 p-3 text-amber-900">Simulação no Sandbox. Use apenas dados de teste. Pagamentos simulados não liberam acesso real.</p>}
      {billing !== "ativo" && billing !== "pendente" && billing !== "atrasado" && (
        <>
          {/* Planos */}
          <div className="grid gap-4 md:grid-cols-2">
            {(["mensal", "anual"] as const).map((c) => {
              const p = PLANS[c];
              const sel = cycle === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => setCycle(c)}
                  className={cn(
                    "relative rounded-2xl border p-5 text-left transition",
                    sel ? "border-2 border-primary bg-primary/5" : "hover:border-primary/50",
                  )}
                >
                  {c === "anual" && (
                    <span className="absolute right-4 top-4 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold text-primary-foreground">2 meses grátis</span>
                  )}
                  <p className="text-sm font-semibold text-muted-foreground">{c === "mensal" ? "Mensal" : "Anual"}</p>
                  <p className="mt-1 text-3xl font-extrabold tracking-tight">
                    {brl(p.price)}
                    <span className="text-base font-semibold text-muted-foreground">/{c === "mensal" ? "mês" : "ano"}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {c === "anual" ? `equivale a ${brl(p.monthly)}/mês · ` : ""}
                    {p.note}
                  </p>
                  <span className={cn("mt-3 inline-flex h-5 w-5 items-center justify-center rounded-full border", sel && "border-primary bg-primary text-primary-foreground")}>
                    {sel && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
            <div className="rounded-2xl border p-5">
              <p className="font-semibold">O que está incluído</p>
              <ul className="mt-3 space-y-2 text-sm">
                {PLAN_FEATURES.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {f}
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4" /> Seus dados continuam no Core; cancele quando quiser.
              </p>
            </div>

            <div className="rounded-2xl border p-5">
              <p className="font-semibold">Dados para a cobrança</p>
              {!st.isAdmin ? (
                <p className="mt-3 text-sm text-muted-foreground">Só o administrador da empresa pode contratar. Peça a ele para abrir esta página.</p>
              ) : !st.enabled ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {st.configured ? "A contratação ainda não foi liberada." : "A cobrança ainda não foi configurada."} Fale com o suporte pelo{" "}
                  <a className="font-semibold text-primary underline" href={WHATSAPP} target="_blank" rel="noreferrer">WhatsApp</a>.
                </p>
              ) : (
                <form
                  className="mt-3 grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (canSubmit) start.mutate();
                  }}
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor="b-name">Nome ou razão social</Label>
                    <Input id="b-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="organization" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="b-doc">CPF ou CNPJ</Label>
                    <Input id="b-doc" inputMode="numeric" value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} placeholder="Somente números" />
                    {form.document.replace(/\D/g, "").length >= 11 && !docOk && <p className="text-xs text-destructive">CPF ou CNPJ inválido.</p>}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor="b-email">E-mail para a fatura</Label>
                      <Input id="b-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="b-phone">WhatsApp (opcional)</Label>
                      <Input id="b-phone" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">{(["PIX","BOLETO"] as const).map(m=><Button key={m} type="button" variant={method===m?"default":"outline"} onClick={()=>setMethod(m)}>{m==="PIX"?"Pix":"Boleto"}</Button>)}</div>
                  <Button type="submit" size="lg" className="mt-1" disabled={!canSubmit || start.isPending}>
                    {start.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
                    Assinar {cycle === "mensal" ? `por ${brl(PLANS.mensal.price)}/mês` : `por ${brl(PLANS.anual.price)}/ano`}
                  </Button>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <QrCode className="h-3.5 w-3.5" /> Pagamento seguro pelo Asaas: Pix ou boleto.
                  </p>

                </form>
              )}
            </div>
          </div>
        </>
      )}

      <p className="text-xs text-muted-foreground">
        Dúvidas sobre a assinatura?{" "}
        <a className="font-semibold text-primary underline" href={WHATSAPP} target="_blank" rel="noreferrer">Fale com o suporte do Core</a>.
      </p>
    </div>
  );
}

function StatusCard({ trial, left, billing, periodEnd, cycle, paidNow, manual }: {
  trial: boolean; left: number | null; billing: string | null; periodEnd: string | null; cycle: BillingCycle | null; paidNow: boolean; manual: boolean;
}) {
  let tone = "border-border bg-card";
  let title = "";
  let text = "";
  if (manual) {
    tone = "border-primary/40 bg-primary/5";
    title = "Assinatura ativa";
    text = "Sua empresa tem um contrato direto com a equipe do Core. Para mudanças, fale com o suporte.";
  } else if (billing === "ativo") {
    tone = "border-primary/40 bg-primary/5";
    title = paidNow ? "Pagamento confirmado. Obrigado!" : `Assinatura ativa · Plano ${cycle === "anual" ? "anual" : "mensal"}`;
    text = periodEnd ? `Próxima cobrança em ${fmtDate(periodEnd)}.` : "Tudo certo com a sua assinatura.";
  } else if (billing === "atrasado") {
    tone = "border-destructive/40 bg-destructive/5";
    title = "Pagamento em atraso";
    text = "Pague a fatura para não perder o acesso. Depois de 7 dias do vencimento, o acesso fica bloqueado até o pagamento.";
  } else if (billing === "cancelado") {
    tone = "border-destructive/40 bg-destructive/5";
    title = "Assinatura cancelada";
    text = "Escolha um plano abaixo para voltar a usar o Core. Seus dados continuam guardados.";
  } else if (billing === "pendente") {
    title = "Aguardando o pagamento";
    text = "Assim que a fatura for paga, a assinatura fica ativa automaticamente.";
  } else if (trial) {
    const ended = left != null && left <= 0;
    tone = ended ? "border-destructive/40 bg-destructive/5" : "border-border bg-card";
    title = ended ? "Seu teste grátis terminou" : `Teste grátis · ${left === 1 ? "falta 1 dia" : `faltam ${left} dias`}`;
    text = ended
      ? "Seus dados continuam guardados. Escolha um plano para voltar a usar o Core agora."
      : "Assine agora para continuar sem interrupção quando o teste acabar.";
  } else {
    title = "Assinatura";
    text = "Escolha um plano abaixo.";
  }
  return (
    <div className={cn("rounded-2xl border p-5", tone)}>
      <p className="text-lg font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
