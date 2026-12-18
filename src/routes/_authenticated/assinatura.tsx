import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Barcode,
  Check,
  ChevronLeft,
  Copy,
  Loader2,
  LockKeyhole,
  QrCode,
  RefreshCw,
  ReceiptText,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useWorkspace } from "@/hooks/useWorkspace";
import { BillingHub } from "@/components/billing/BillingHub";
import { getBillingStatus, startSubscription, getTransparentPayment } from "@/lib/billing/billing.functions";
import { PLANS, brl, validDocument, type BillingCycle } from "@/lib/billing/plans";

export const Route = createFileRoute("/_authenticated/assinatura")({
  head: () => ({ meta: [{ title: "Assinatura e cobranças · Core Suite" }] }),
  component: SubscriptionPage,
});
const support =
  "https://wa.me/5512982618659?text=" + encodeURIComponent("Olá! Preciso de ajuda com a assinatura do Core.");
const date = (s: string) => s.slice(0, 10).split("-").reverse().join("/");
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed";
const primary = button + " bg-blue-600 text-white hover:bg-blue-700";
const secondary = button + " border bg-card hover:bg-muted";
const panel = "min-w-0 rounded-2xl border bg-card p-5 sm:p-6";
const input =
  "mt-1.5 w-full min-w-0 rounded-xl border bg-background px-3 py-2.5 text-base font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 sm:text-sm";
const option = (on: boolean) =>
  "flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold transition " +
  (on ? "border-blue-500 bg-blue-500/10 ring-1 ring-blue-500" : "hover:bg-muted");

function SubscriptionPage() {
  const { activeOrganization: org } = useWorkspace();
  if (!org || org.support)
    return (
      <p className="p-6 text-sm">Selecione sua empresa fora do modo de suporte para consultar a assinatura.</p>
    );
  return <BillingHub key={org.id} organizationId={org.id} checkout={(embedded,selection) => selection?<Checkout key={selection.revision} revision={selection.revision} monthly={selection.monthly} id={org.id} embedded={embedded} />:<p className="text-sm">Escolha seu plano em Ajustar plano para continuar com o pagamento.</p>} />;
}

function Checkout({ id, embedded = false,monthly,revision }: { id: string; embedded?: boolean;monthly:number;revision:number }) {
  const statusFn = useServerFn(getBillingStatus),
    startFn = useServerFn(startSubscription),
    paymentFn = useServerFn(getTransparentPayment);
  const [cycle, setCycle] = useState<BillingCycle>("mensal"),
    [method, setMethod] = useState<"PIX" | "BOLETO">("PIX");
  const [review, setReview] = useState(false),
    [started, setStarted] = useState(false);
  const [form, setForm] = useState({ name: "", document: "", email: "", phone: "" });
  const [copied, setCopied] = useState("");
  const q = useQuery({
    queryKey: ["billing-status", id],
    queryFn: () => statusFn({ data: { organizationId: id } }),
    retry: 1,
    gcTime: 0,
    refetchInterval: (q) =>
      ["pendente", "atrasado"].includes(q.state.data?.subscription?.billingStatus ?? "") ||
      (started && !q.state.data?.subscription?.billingStatus)
        ? 10000
        : false,
  });
  const st = q.data,
    sub = st?.subscription,
    state = sub?.billingStatus,
    sandbox = st?.environment === "sandbox";
  const waiting = state === "pendente" || state === "atrasado";
  const showPayment = !!(st?.isAdmin && st.configured && (waiting || state === "ativo"));
  const payment = useQuery({
    queryKey: ["core-invoice", id, st?.environment, state],
    queryFn: () => paymentFn({ data: { organizationId: id } }),
    enabled: showPayment,
    retry: 1,
    gcTime: 0,
    refetchInterval: (q) => (waiting && !q.state.data && q.state.dataUpdateCount < 4 ? 12000 : false),
  });
  const start = useMutation({
    mutationFn: () =>
      startFn({ data: { organizationId: id, cycle, method,expectedPrice:monthly,revision, ...form, phone: form.phone || undefined } }),
    retry: false,
    onSuccess: () => {
      setStarted(true);
      setReview(false);
      setForm({ name: "", document: "", email: "", phone: "" });
      q.refetch();
    },
    onError: () => {
      q.refetch();
    },
  });
  useEffect(() => {
    if (st?.org.name && !started) setForm((f) => (f.name ? f : { ...f, name: st.org.name }));
  }, [st?.org.name, started]);
  const plan = {...PLANS[cycle],monthly,price:monthly},
    annual = cycle === "anual",
    manual = st?.org.status === "active" && !state;
  const available = st?.org.status === "trial" && !state && !started;
  const invoice = payment.data,
    code = invoice?.pix?.payload || invoice?.boleto?.identificationField;
  const expired =
    !!invoice?.pix?.expirationDate &&
    Date.parse(
      invoice.pix.expirationDate.replace(" ", "T") + (invoice.pix.expirationDate.includes("T") ? "" : "-03:00"),
    ) <= Date.now();
  const refresh = () => {
    q.refetch();
    if (showPayment) payment.refetch();
  };
  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      toast.success("Código copiado.");
    } catch {
      toast.error("Selecione o código para copiar manualmente.");
    }
  };
  if (q.isPending)
    return (
      <p className="p-6" role="status">
        Consultando assinatura…
      </p>
    );
  if (!st || q.isError)
    return (
      <div className="space-y-3 p-6">
        <p role="alert">Não foi possível consultar a assinatura.</p>
        <button className={secondary} onClick={() => q.refetch()}>
          Tentar novamente
        </button>
      </div>
    );
  const title = manual
    ? "Contrato direto"
    : state === "ativo"
      ? sandbox
        ? "Pagamento simulado"
        : "Assinatura ativa"
      : state === "cancelado"
        ? "Assinatura cancelada"
        : state === "atrasado"
          ? "Pagamento em atraso"
          : waiting
            ? "Aguardando pagamento"
            : available
              ? "Escolha seu plano"
              : started
                ? "Preparando a cobrança"
                : "Consulte o suporte";
  return (
    <main className={embedded ? "w-full space-y-5" : "mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6 md:py-9"}>
      {!embedded && <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 truncate text-sm text-muted-foreground">{st.org.name}</p>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Assinatura e cobranças</h1>
        </div>
        <button
          className={secondary}
          disabled={q.isFetching || payment.isFetching || start.isPending}
          onClick={refresh}
        >
          <RefreshCw size={15} className={q.isFetching || payment.isFetching ? "animate-spin" : ""} />
          Atualizar
        </button>
      </header>}
      {sandbox && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Sandbox · Use apenas dados de teste. Esta simulação não gera cobrança real nem altera o acesso da
          empresa.
        </p>
      )}
      {available ? (
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_0.82fr]">
          <section className={panel}>
            <div className="mb-5 flex items-center gap-3 text-sm">
              <span className="inline-flex items-center gap-2 font-medium">
                <span className="grid size-6 place-items-center rounded-full bg-blue-600 text-xs text-white">
                  {review ? <Check size={14} /> : 1}
                </span>
                Dados
              </span>
              <span className="h-px w-8 bg-border" />
              <span className="inline-flex items-center gap-2">
                <span
                  className={
                    "grid size-6 place-items-center rounded-full text-xs " +
                    (review ? "bg-blue-600 text-white" : "bg-muted")
                  }
                >
                  2
                </span>
                Revisão
              </span>
            </div>
            {review ? (
              <div className="space-y-5">
                <h2 className="text-xl font-semibold">Revise a assinatura</h2>
                <dl className="divide-y text-sm">
                  {[
                    ["Empresa", st.org.name],
                    ["Pagador", form.name],
                    ["CPF ou CNPJ", form.document],
                    ["E-mail", form.email],
                    ["Pagamento", method === "PIX" ? "Pix" : "Boleto"],
                    ["Frequência", annual ? "Anual" : "Mensal"],
                    ["Valor por cobrança", brl(plan.price)],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-3">
                      <dt className="shrink-0 text-muted-foreground">{k}</dt>
                      <dd className="break-words text-right font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm text-muted-foreground">
                  Ao confirmar, você solicita uma assinatura recorrente com a primeira cobrança para hoje. Cada
                  fatura precisa ser paga por {method === "PIX" ? "Pix" : "boleto"}.
                </p>
                {start.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    {start.error.message}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className={secondary}
                    disabled={start.isPending}
                    onClick={() => {
                      setReview(false);
                      start.reset();
                    }}
                  >
                    <ChevronLeft size={15} />
                    Editar
                  </button>
                  <button
                    className={primary + " flex-1"}
                    disabled={start.isPending || !st.enabled || !st.isAdmin}
                    onClick={() => start.mutate()}
                  >
                    {start.isPending ? <Loader2 size={17} className="animate-spin" /> : <LockKeyhole size={15} />}
                    {sandbox ? "Simular" : "Confirmar"} {brl(plan.price)}
                  </button>
                </div>
              </div>
            ) : (
              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (st.enabled && st.isAdmin && validDocument(form.document) && form.name.trim().length >= 3)
                    setReview(true);
                }}
              >
                <h2 className="text-xl font-semibold">{title}</h2>
                {st.org.trialExpiresAt && (
                  <p className="text-sm text-muted-foreground">
                    Fim do período de teste em {date(st.org.trialExpiresAt)}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  {(["mensal"] as BillingCycle[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={cycle === c}
                      className={option(cycle === c) + " flex-col !items-start text-left"}
                      onClick={() => setCycle(c)}
                    >
                      <span className="flex w-full items-center justify-between">
                        {c === "mensal" ? "Mensal" : "Anual"}
                        {cycle === c && <Check size={15} />}
                      </span>
                      <span className="text-base font-semibold sm:text-lg">{brl(monthly)}</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {c === "mensal" ? "Por mês" : "Por ano"}
                      </span>
                    </button>
                  ))}
                </div>
                {(!st.isAdmin || !st.enabled) && (
                  <p className="rounded-lg bg-muted p-4 text-sm">
                    {!st.isAdmin
                      ? "Peça ao administrador da empresa para contratar."
                      : "A contratação online está indisponível para esta empresa. Fale com o suporte."}
                  </p>
                )}
                {st.isAdmin && (
                  <>
                    <fieldset disabled={!st.enabled} className="grid gap-4 sm:grid-cols-2 disabled:opacity-60">
                      <legend className="mb-3 text-sm font-semibold">Dados de cobrança</legend>
                      <label className="text-sm font-medium sm:col-span-2">
                        Nome ou razão social
                        <input
                          className={input}
                          required
                          minLength={3}
                          maxLength={120}
                          autoComplete="organization"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                        />
                      </label>
                      <label className="text-sm font-medium">
                        CPF ou CNPJ
                        <input
                          className={input}
                          required
                          inputMode="numeric"
                          maxLength={18}
                          placeholder="Somente números"
                          value={form.document}
                          onChange={(e) =>
                            setForm({ ...form, document: e.target.value.replace(/\D/g, "").slice(0, 14) })
                          }
                        />
                        {form.document.length >= 11 && !validDocument(form.document) && (
                          <span className="text-xs text-destructive">Confira o CPF ou CNPJ.</span>
                        )}
                      </label>
                      <label className="text-sm font-medium">
                        Celular <span className="font-normal text-muted-foreground">(opcional)</span>
                        <input
                          className={input}
                          type="tel"
                          autoComplete="tel"
                          maxLength={20}
                          placeholder="(00) 00000-0000"
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        />
                      </label>
                      <label className="text-sm font-medium sm:col-span-2">
                        E-mail de cobrança
                        <input
                          className={input}
                          type="email"
                          required
                          maxLength={160}
                          autoComplete="email"
                          placeholder="financeiro@empresa.com.br"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                        />
                      </label>
                    </fieldset>
                    <fieldset>
                      <legend className="mb-3 text-sm font-semibold">Forma de pagamento</legend>
                      <div className="grid grid-cols-2 gap-3">
                        {(["PIX", "BOLETO"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={method === m}
                            className={option(method === m)}
                            onClick={() => setMethod(m)}
                          >
                            {m === "PIX" ? (
                              <>
                                <QrCode size={18} />
                                Pix
                              </>
                            ) : (
                              <>
                                <Barcode size={18} />
                                Boleto
                              </>
                            )}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <button
                      type="submit"
                      className={primary + " w-full"}
                      disabled={
                        !st.enabled ||
                        !validDocument(form.document) ||
                        form.name.trim().length < 3 ||
                        !form.email.trim()
                      }
                    >
                      Revisar assinatura <ArrowRight size={16} />
                    </button>
                  </>
                )}
              </form>
            )}
          </section>
          <aside className="min-w-0 space-y-4">
            <div className="relative overflow-hidden rounded-2xl bg-[#071a3d] p-6 text-white">
              <div
                aria-hidden
                className="absolute -right-20 -top-24 size-64 rounded-full border-[32px] border-blue-400/10 ring-[32px] ring-blue-400/5"
              />
              <p className="mb-6 flex items-center gap-2 text-sm font-medium text-blue-100">
                <ReceiptText size={18} />
                Resumo da assinatura
              </p>
              <h2 className="relative text-lg font-semibold">Core Suite CRM · {annual ? "Anual" : "Mensal"}</h2>
              <p className="mt-2 text-3xl font-semibold tracking-tight">
                {brl(plan.price)}{" "}
                <span className="text-sm font-normal text-blue-100">/ {annual ? "ano" : "mês"}</span>
              </p>
              {annual && (
                <p className="mt-2 text-sm text-emerald-300">
                  Economia de {brl(PLANS.mensal.price * 12 - plan.price)} por ano
                </p>
              )}
              <div className="mt-6 space-y-3 border-t border-white/15 pt-5 text-sm text-blue-100">
                <p className="flex justify-between gap-3">
                  <span>Frequência</span>
                  <span>{annual ? "Uma vez por ano" : "Todo mês"}</span>
                </p>
                <p className="flex justify-between gap-3">
                  <span>Equivalente mensal</span>
                  <span>{brl(plan.monthly)}</span>
                </p>
                <p className="flex justify-between gap-3 font-semibold text-white">
                  <span>Primeira cobrança</span>
                  {brl(plan.price)}
                </p>
              </div>
            </div>
            <div className={panel}>
              <h3 className="mb-4 font-semibold">Sobre a assinatura</h3>
              <ul className="space-y-3 text-sm">
                {["Plano e adicionais conforme o resumo acima","Renovação mensal","Ajustes pelo administrador da conta"].map((f) => (
                  <li className="flex gap-2" key={f}>
                    <Check size={17} className="shrink-0 text-emerald-600" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      ) : (
        <>
          <section className={panel} aria-live="polite">
            <div className="flex items-center gap-3">
              <span
                className={
                  "rounded-xl p-3 " + (waiting ? "bg-amber-500/10 text-amber-600" : "bg-blue-500/10 text-blue-600")
                }
              >
                <ReceiptText size={21} />
              </span>
              <div>
                <h2 className="text-lg font-semibold">{title}</h2>
                <p className="text-sm text-muted-foreground">
                  {manual
                    ? "Sua assinatura é administrada diretamente pela equipe do Core."
                    : state === "cancelado"
                      ? "Para reativar a assinatura, fale com o suporte."
                      : waiting
                        ? "A confirmação aparece aqui após o processamento pelo Asaas."
                        : state === "ativo"
                          ? "Core Suite CRM · Plano " + sub?.cycle
                          : started
                            ? "Aguarde a atualização do Asaas."
                            : "Entre em contato para consultar seu contrato."}
                </p>
              </div>
            </div>
            {sub?.cycle && !manual && (
              <dl className="mt-5 grid gap-4 border-t pt-5 text-sm sm:grid-cols-3">
                {[
                  ["Plano", sub.cycle === "anual" ? "Anual" : "Mensal"],
                  [
                    "Último pagamento",
                    sub.lastPaymentAt
                      ? new Date(sub.lastPaymentAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
                      : "—",
                  ],
                  ["Fim do período", sub.periodEnd ? date(sub.periodEnd) : "—"],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="mt-1 font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
          {waiting && !showPayment && (
            <p className={panel}>
              {st.isAdmin
                ? "A cobrança está temporariamente indisponível. Fale com o suporte."
                : "O administrador da empresa pode acessar os dados de pagamento."}
            </p>
          )}
          {showPayment && (
            <section className={panel}>
              <h2 className="mb-4 font-semibold">Fatura em aberto</h2>
              {payment.isPending ? (
                <p role="status">Consultando fatura…</p>
              ) : payment.isError ? (
                <p role="alert">Não foi possível consultar a fatura. Clique em Atualizar para tentar novamente.</p>
              ) : !invoice ? (
                <p className="text-sm text-muted-foreground">
                  {waiting
                    ? "O Asaas ainda não retornou uma fatura em aberto. Se já pagou, aguarde a confirmação."
                    : "Nenhuma fatura em aberto."}
                </p>
              ) : (
                <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr]">
                  {invoice.pix && !expired && (
                    <img
                      className="mx-auto size-48 rounded-xl border bg-white p-2"
                      src={"data:image/png;base64," + invoice.pix.encodedImage}
                      alt="QR Code para pagamento Pix"
                    />
                  )}
                  <div className={"min-w-0 space-y-3 " + (!invoice.pix || expired ? "sm:col-span-2" : "")}>
                    <p className="text-2xl font-semibold">{brl(invoice.value)}</p>
                    <p className="text-sm">
                      Vencimento em {date(invoice.dueDate)} · {invoice.method === "PIX" ? "Pix" : "Boleto"}
                    </p>
                    {expired ? (
                      <p>O QR Code expirou. Atualize a fatura antes de pagar.</p>
                    ) : code ? (
                      <>
                        <label className="block text-sm font-medium">
                          {invoice.pix ? "Pix copia e cola" : "Linha digitável"}
                          <input className={input} readOnly value={code} onFocus={(e) => e.target.select()} />
                        </label>
                        <button className={primary} onClick={copy}>
                          <Copy size={16} />
                          {copied === code ? "Copiado" : invoice.pix ? "Copiar Pix" : "Copiar linha digitável"}
                        </button>
                      </>
                    ) : (
                      <p>Fale com o suporte para obter o código de pagamento.</p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <ShieldCheck size={16} />
          Pagamentos processados pelo Asaas
        </span>
        <a href={support} className="font-medium underline" target="_blank" rel="noreferrer">
          Falar com o suporte
        </a>
      </footer>
    </main>
  );
}
