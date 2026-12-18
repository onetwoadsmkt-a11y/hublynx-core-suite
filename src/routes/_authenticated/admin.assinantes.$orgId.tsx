import { useLocation } from "@tanstack/react-router";
import { WhatsAppAdmin } from "@/components/WhatsAppPanel";
import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Database, ExternalLink, HardDrive, LifeBuoy, RefreshCw, Sparkles, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  deleteSubscriberOrg, getSubscriberDetail, measureSubscriberUsage, saveAiPlan, saveContractTerms, setSubscriberActive, type SubscriberDetail,
} from "@/lib/platform/subscribers.functions";
import {
  addOrgMemberByEmail, saveOrganization, setOrganizationModule, setOrgMembership, setOrgStoragePackage, setUserModulePermission,
} from "@/lib/platform/platform.functions";
import { AI_PACKAGES } from "@/lib/billing/pricing";
import { ORG_MODULE_HINTS, ORG_MODULE_LABELS, type CoreModuleCode } from "@/lib/org/modules-map";
import { aiLevel, aiPercent, monthLabelBR } from "@/lib/ai/core-ai-plan";
import { useWorkspace } from "@/hooks/useWorkspace";
import { StateBadge, UsageBar, brl, dateBR, dateTimeBR, mb, planLabel } from "@/components/admin/subscriber-ui";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/admin/assinantes/$orgId")({
  head: () => ({ meta: [{ title: "Assinante — Central Administrativa" }] }),
  component: SubscriberPage,
});



const ROLE_LABEL: Record<string, string> = { org_admin: "Administrador", user: "Usuário", guest: "Cliente (portal)" };
const EVENT_LABEL: Record<string, string> = {
  PAYMENT_CREATED: "Cobrança criada",
  PAYMENT_RECEIVED: "Pagamento recebido",
  PAYMENT_CONFIRMED: "Pagamento confirmado",
  PAYMENT_OVERDUE: "Pagamento atrasado",
  PAYMENT_DELETED: "Cobrança removida",
  PAYMENT_REFUNDED: "Pagamento estornado",
  SUBSCRIPTION_CREATED: "Assinatura criada",
  SUBSCRIPTION_DELETED: "Assinatura cancelada",
  SUBSCRIPTION_INACTIVATED: "Assinatura inativada",
};

function SubscriberPage() {
  const { orgId } = Route.useParams();
  const fn = useServerFn(getSubscriberDetail);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["subscriber-detail", orgId],
    queryFn: () => fn({ data: { orgId } }),
  });
  const { setActiveOrganization } = useWorkspace();
  const navigate = useNavigate();

  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando assinante…</p>;
  if (isError || !data)
    return (
      <p className="text-sm">
        Não foi possível carregar.{" "}
        <button className="underline" onClick={() => refetch()}>Tentar de novo</button>
      </p>
    );

  const d = data;
  return (
    <div className="space-y-5">
      <Link to="/admin/assinantes" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Assinaturas
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{d.org.name}</h1>
            <StateBadge state={d.state} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {planLabel(d.subscription?.plan) ?? "Sem plano"} · {d.members.filter((m) => m.status === "active" && m.role !== "guest").length} usuário(s) ·
            cliente desde {dateBR(d.subscription?.started_at ?? d.org.created_at)}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setActiveOrganization(d.org.id);
            void navigate({ to: "/dashboard" });
          }}
        >
          <LifeBuoy className="mr-2 h-4 w-4" /> Abrir em modo suporte
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Mensalidade (tabela)" value={brl(d.bill.total)} sub={d.terms.configured ? "condições do contrato" : d.subscription?.via_asaas ? "pelo Asaas" : "contrato direto"} />
        <Kpi label="Usuários" value={`${d.members.filter((m) => m.status === "active" && m.role !== "guest").length}${d.org.contracted_users ? ` / ${d.org.contracted_users}` : ""}`} sub="ativos / contratados" />
        <Kpi label="Banco de dados" value={mb(d.usage.database_mb)} sub={`de ${mb(d.usage.database_limit_mb)}`} bar={[d.usage.database_mb, d.usage.database_limit_mb]} />
        <Kpi
          label="Core AI no mês"
          value={d.modules.some((m) => m.code === "core_ai" && m.enabled) ? `${d.ai.used} / ${d.ai.quota}` : "—"}
          sub={d.modules.some((m) => m.code === "core_ai" && m.enabled) ? "análises usadas / franquia" : "não contratado"}
          bar={d.modules.some((m) => m.code === "core_ai" && m.enabled) ? [d.ai.used, d.ai.quota] : undefined}
        />
      </div>

      {d.org.id !== "2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f" && <StatusActions key={d.org.id} d={d} />}
      <SectionTitle n="1" title="Empresa e responsável" />
      <CompanyTab d={d} />
      <SectionTitle n="2" title="Plano e mensalidade" />
      <BillingTab d={d} />
      <SectionTitle n="3" title="Usuários desta conta" />
      <UsersTab d={d} />
      <SectionTitle n="4" title="Módulos ativos e Core AI" />
      <ModulesTab d={d} />
      <WhatsAppAdmin key={d.org.id} org={d.org.id} />
      <SectionTitle n="5" title="Consumo" />
      <UsageTab d={d} />
    </div>
  );
}

function Kpi({ label, value, sub, bar }: { label: string; value: string; sub: string; bar?: [number, number] }) {
  return (
    <Card className="rounded-2xl p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
      {bar && <UsageBar used={bar[0]} limit={bar[1]} className="mt-2" />}
    </Card>
  );
}

function Section({ title, desc, children, action }: { title: string; desc?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

function SectionTitle({ n, title }: { n: string; title: string }) {
  return (
    <h2 className="flex items-center gap-2 pt-4 text-lg font-semibold">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{n}</span>
      {title}
    </h2>
  );
}

function StatusActions({ d }: { d: SubscriberDetail }) {
  const setActive = useServerFn(setSubscriberActive);
  const del = useServerFn(deleteSubscriberOrg);
  const refresh = useRefresh(d.org.id);
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState("");
  const fromList = useLocation({ select: loc => loc.hash === "excluir-assinante" });
  const [askDelete, setAskDelete] = useState(fromList);
  const qc = useQueryClient();
  useEffect(() => {
    if (fromList) document.getElementById("excluir-assinante")?.scrollIntoView({ block: "center" });
  }, [fromList]);
  const off = d.org.status === "suspended" || d.org.status === "cancelled";
  const toggle = useMutation({
    mutationFn: () => setActive({ data: { orgId: d.org.id, active: off } }),
    onSuccess: () => { refresh(); toast.success(off ? "Conta ativada" : "Conta desativada"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => del({ data: { orgId: d.org.id, confirmName: confirm } }),
    onSuccess: (r) => {
      toast.success(`Assinante excluído. Logins removidos: ${r.users}.`);
      if (r.pending) toast.warning("Alguns logins precisam de revisão. Nenhum login com vínculo pendente de verificação foi removido.");
      void qc.invalidateQueries({ queryKey: ["subscriber-hub"] });
      void qc.invalidateQueries({ queryKey: ["my-org-access"] });
      void navigate({ to: "/admin/assinantes", replace: true });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card className="rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 font-semibold">Status da conta <StateBadge state={d.state} /></p>
          <p className="text-muted-foreground">
            {off ? "Desativada: ninguém da empresa entra no Core. Os dados ficam guardados." : "Ativa: a equipe da empresa usa o Core normalmente."}
            {d.org.status === "trial" ? ` Teste termina em ${dateBR(d.org.trial_expires_at)}.` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={off ? "default" : "outline"} disabled={toggle.isPending || remove.isPending} onClick={() => { setConfirm(""); if (off) setAskDelete(false); toggle.mutate(); }}>
            {off ? "Ativar conta" : "Desativar conta"}
          </Button>
          <Button id="excluir-assinante" variant="ghost" className="text-destructive hover:text-destructive"
            disabled={toggle.isPending || remove.isPending} aria-expanded={askDelete}
            onClick={() => { setConfirm(""); setAskDelete(!askDelete); }}>
            Excluir assinante
          </Button>
        </div>
      </div>
      {askDelete && (
        <div className="mt-4 space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <p className="font-semibold text-destructive">Excluir o assinante “{d.org.name}”?</p>
          <p>A exclusão é permanente. Remove os dados da empresa no Core e pode apagar logins exclusivos. Usuários de outras empresas mantêm seus acessos.</p>
          <p className="font-medium">A exclusão no Core não cancela cobranças no Asaas. Se houver uma assinatura recorrente, confira o cancelamento antes de prosseguir.</p>
          {!off ? <p>Primeiro, clique em <strong>Desativar conta</strong> acima. Isso bloqueia o acesso da equipe e preserva os dados até a confirmação final.</p> :
            <>
              <Label htmlFor="confirm-org-name">Digite o nome da empresa para confirmar</Label>
              <Input id="confirm-org-name" autoComplete="off" disabled={remove.isPending} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={d.org.name} />
            </>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={remove.isPending || toggle.isPending} onClick={() => { setConfirm(""); setAskDelete(false); }}>Fechar</Button>
            {off && <Button variant="destructive" disabled={remove.isPending || toggle.isPending || !confirm.trim() || confirm.trim().toLowerCase() !== d.org.name.trim().toLowerCase()} onClick={() => remove.mutate()}>
              {remove.isPending ? "Excluindo…" : "Excluir definitivamente"}
            </Button>}
          </div>
        </div>
      )}
    </Card>
  );
}

function useRefresh(orgId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["subscriber-detail", orgId] });
    qc.invalidateQueries({ queryKey: ["subscriber-hub"] });
  };
}

// ---------------------------------------------------------------- empresa e status

function CompanyTab({ d }: { d: SubscriberDetail }) {
  const save = useServerFn(saveOrganization);
  const refresh = useRefresh(d.org.id);
  const [f, setF] = useState({
    name: d.org.name,
    document: d.org.document ?? "",
    responsible_name: d.org.responsible_name ?? "",
    email: d.org.email ?? "",
    phone: d.org.phone ?? "",
    status: d.org.status as "active" | "suspended" | "cancelled" | "trial",
    contracted_users: d.org.contracted_users || 3,
  });
  const m = useMutation({
    mutationFn: () => save({ data: { id: d.org.id, slug: d.org.slug, ...f } }),
    onSuccess: () => { refresh(); toast.success("Dados da empresa salvos"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <div>
      <div>
        <Section title="Dados da empresa" desc="Cadastro usado na Central, nas cobranças e no contato.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Razão social / nome"><Input value={f.name} onChange={set("name")} /></Field>
            <Field label="CNPJ / CPF"><Input value={f.document} onChange={set("document")} /></Field>
            <Field label="Responsável"><Input value={f.responsible_name} onChange={set("responsible_name")} /></Field>
            <Field label="E-mail"><Input type="email" value={f.email} onChange={set("email")} /></Field>
            <Field label="Telefone / WhatsApp"><Input value={f.phone} onChange={set("phone")} /></Field>
            <Field label="Login do responsável (administrador)">
              <Input readOnly value={d.members.filter((m) => m.role === "org_admin").map((m) => m.email).filter(Boolean).join(", ") || "—"} />
            </Field>
            <Field label="Usuários contratados">
              <Input type="number" min={1} value={f.contracted_users} onChange={(e) => setF({ ...f, contracted_users: Math.max(1, Number(e.target.value) || 1) })} />
            </Field>
          </div>
          <div className="mt-4 flex justify-end">
            <Button disabled={m.isPending || !f.name.trim()} onClick={() => m.mutate()}>Salvar dados</Button>
          </div>
        </Section>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- usuários

function UsersTab({ d }: { d: SubscriberDetail }) {
  const refresh = useRefresh(d.org.id);
  const add = useServerFn(addOrgMemberByEmail);
  const setMember = useServerFn(setOrgMembership);
  const setPerm = useServerFn(setUserModulePermission);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"user" | "org_admin">("user");
  const enabled = d.modules.filter((m) => m.enabled);
  const run = (p: Promise<unknown>, ok: string) =>
    p.then(() => { refresh(); toast.success(ok); }).catch((e: Error) => toast.error(e.message));
  const active = d.members.filter((m) => m.status === "active" && m.role !== "guest").length;

  return (
    <div className="space-y-4">
      <Section
        title="Usuários da empresa"
        desc={`${active} ativo(s)${d.org.contracted_users ? ` de ${d.org.contracted_users} contratados` : ""}. Administrador vê todos os módulos da empresa; usuário vê só os marcados.`}
      >
        {d.members.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum usuário ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Pessoa</th>
                  <th className="px-3 py-2 font-medium">Papel</th>
                  <th className="px-3 py-2 font-medium">Último acesso</th>
                  <th className="px-3 py-2 font-medium">Módulos</th>
                  <th className="py-2 pl-3 text-right font-medium">Acesso</th>
                </tr>
              </thead>
              <tbody>
                {d.members.map((m) => (
                  <tr key={m.user_id} className="border-t align-top">
                    <td className="py-3 pr-3">
                      <p className="font-medium">{m.name}</p>
                      <p className="text-xs text-muted-foreground">{m.email}</p>
                      {m.banned && <p className="text-xs text-rose-600">Login bloqueado</p>}
                      {m.kind && m.status === "active" && (
                        <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {m.kind === "completo" ? "Usuário completo" : m.kind === "projeto" ? "Usuário de projeto" : "Portal · grátis"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Select
                        value={m.role}
                        onValueChange={(v) =>
                          run(setMember({ data: { organization_id: d.org.id, user_id: m.user_id, role: v as "user", status: m.status as "active" } }), "Papel atualizado")
                        }
                      >
                        <SelectTrigger className="h-8 w-[150px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(ROLE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">{dateTimeBR(m.last_sign_in_at)}</td>
                    <td className="px-3 py-3">
                      {m.role === "org_admin" ? (
                        <span className="text-xs text-muted-foreground">Todos os contratados</span>
                      ) : m.role === "guest" ? (
                        <span className="text-xs text-muted-foreground">Só o portal</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {enabled.map((mod) => {
                            const on = m.modules.includes(mod.code);
                            return (
                              <button
                                key={mod.code}
                                type="button"
                                aria-pressed={on}
                                onClick={() =>
                                  run(setPerm({ data: { organization_id: d.org.id, user_id: m.user_id, module_id: mod.id, can_access: !on } }), "Permissão atualizada")
                                }
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
                              >
                                {ORG_MODULE_LABELS[mod.code as CoreModuleCode] ?? mod.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <Switch
                        checked={m.status === "active"}
                        aria-label={`Acesso de ${m.name}`}
                        onCheckedChange={(v) =>
                          run(setMember({ data: { organization_id: d.org.id, user_id: m.user_id, role: m.role as "user", status: v ? "active" : "inactive" } }), v ? "Acesso liberado" : "Acesso pausado")
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="Adicionar usuário existente" desc="A pessoa precisa já ter conta no Core. Para criar a conta, use “Novo assinante” na lista.">
        <div className="flex flex-wrap gap-2">
          <Input type="email" placeholder="email@empresa.com.br" value={email} onChange={(e) => setEmail(e.target.value)} className="min-w-[220px] flex-1" />
          <Select value={role} onValueChange={(v) => setRole(v as "user" | "org_admin")}>
            <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="user">Usuário</SelectItem>
              <SelectItem value="org_admin">Administrador</SelectItem>
            </SelectContent>
          </Select>
          <Button
            disabled={!email.includes("@")}
            onClick={() => run(add({ data: { organization_id: d.org.id, email, role } }).then(() => setEmail("")), "Usuário adicionado")}
          >
            <UserPlus className="mr-2 h-4 w-4" /> Adicionar
          </Button>
        </div>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------- cobrança

function BillingTab({ d }: { d: SubscriberDetail }) {
  const s = d.subscription;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <BillSection d={d} />
        {s?.via_asaas && (
        <Section title="Cobrança pelo Asaas" desc="Plano e valor vêm do pagamento.">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <Row k="Plano" v={planLabel(s?.plan) ?? "—"} />
            <Row k="Mensalidade" v={s?.price_monthly ? brl(s.price_monthly) : "—"} />
            <Row k="Ciclo" v={s?.billing_cycle === "anual" || s?.billing_cycle === "YEARLY" ? "Anual" : s?.billing_cycle === "mensal" || s?.billing_cycle === "MONTHLY" ? "Mensal" : "—"} />
            <Row k="Cobrança" v={s?.billing_status ?? (s?.via_asaas ? "—" : "manual")} />
            <Row k="Pago até" v={dateBR(s?.current_period_end)} />
            <Row k="Último pagamento" v={dateBR(s?.last_payment_at)} />
            <Row k="E-mail de cobrança" v={s?.billing_email ?? "—"} />
            <Row
              k="Fatura"
              v={
                s?.last_invoice_url ? (
                  <a href={s.last_invoice_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                    Abrir <ExternalLink className="h-3 w-3" />
                  </a>
                ) : "—"
              }
            />
          </dl>
          {d.ai.configured && d.ai.price > 0 && !(d.ai.freeUntil && new Date().toISOString().slice(0, 10) <= d.ai.freeUntil) && (
            <p className="mt-3 rounded-lg bg-muted/50 p-3 text-sm">
              + Plano Core AI: <strong>{brl(d.ai.price)}/mês</strong> ({d.ai.quota} análises/mês)
            </p>
          )}
        </Section>
        )}
        {d.billingEvents.length > 0 && (
        <Section title="Histórico de cobrança" desc="Eventos recebidos do Asaas (últimos 12).">
          {d.billingEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum evento de cobrança.</p>
          ) : (
            <ul className="divide-y text-sm">
              {d.billingEvents.map((e, i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span>{EVENT_LABEL[e.event] ?? e.event}{e.due_date ? ` · venc. ${dateBR(e.due_date)}` : ""}</span>
                  <span className="text-muted-foreground">{dateTimeBR(e.processed_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        )}
      </div>
      <div className="space-y-4">
      <TermsSection d={d} />
      </div>
    </div>
  );
}

function BillSection({ d }: { d: SubscriberDetail }) {
  return (
    <Section title="Mensalidade pela tabela" desc={`${d.people.full} completo(s) · ${d.people.project} de projeto · ${d.people.portal} no portal`}>
      <ul className="divide-y text-sm">
        {d.bill.lines.map((l) => (
          <li key={l.key} className="flex items-start justify-between gap-3 py-2.5">
            <div>
              <p className="font-medium">{l.label}</p>
              <p className="text-xs text-muted-foreground">{l.detail}</p>
            </div>
            <span className="shrink-0 tabular-nums">{l.free && l.amount === 0 && l.key !== "base" ? "Sem custo" : brl(l.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-between border-t pt-3 font-semibold">
        <span>Total por mês</span>
        <span className="tabular-nums">{brl(d.bill.total)}</span>
      </div>
      {d.bill.capped > 0 && <p className="mt-2 text-xs text-muted-foreground">{d.bill.capped} usuário(s) acima do teto, sem custo.</p>}
    </Section>
  );
}

function TermsSection({ d }: { d: SubscriberDetail }) {
  const save = useServerFn(saveContractTerms);
  const refresh = useRefresh(d.org.id);
  const t = d.terms;
  const [fixed, setFixed] = useState(t.fixedPrice === null ? "" : String(t.fixedPrice));
  const [incl, setIncl] = useState(t.includedUsers === null ? "" : String(t.includedUsers));
  const [cap, setCap] = useState(String(t.userCap));
  const [renew, setRenew] = useState(t.autoRenew);
  const [notes, setNotes] = useState(t.notes ?? "");
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  const run = (clear: boolean) =>
    save({
      data: {
        orgId: d.org.id,
        fixed_price: num(fixed),
        included_users: num(incl) === null ? null : Math.round(num(incl) as number),
        user_cap: Math.max(0, Math.round(num(cap) ?? 10)),
        auto_renew: renew,
        notes: notes.trim() || null,
        clear,
      },
    })
      .then(() => { refresh(); toast.success(clear ? "Volta à tabela padrão" : "Condições salvas"); })
      .catch((e: Error) => toast.error(e.message));
  return (
    <Section title="Condições do contrato" desc={t.configured ? "Valem no lugar da tabela padrão." : "Sem condições: vale a tabela padrão."}>
      <div className="space-y-3">
        <Field label="Mensalidade fixa (R$) — vazio = Plano Core"><Input inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} placeholder="169,90" /></Field>
        <Field label="Usuários incluídos (qualquer tipo) — vazio = 3 completos"><Input inputMode="numeric" value={incl} onChange={(e) => setIncl(e.target.value)} placeholder="10" /></Field>
        <Field label="Teto de usuários cobrados"><Input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} /></Field>
        <label className="flex items-center justify-between text-sm">Renovação automática <Switch checked={renew} onCheckedChange={setRenew} /></label>
        <Field label="Observação"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: cliente piloto" /></Field>
        <Button className="w-full" onClick={() => run(false)}>Salvar condições</Button>
        {t.configured && <Button className="w-full" variant="ghost" onClick={() => run(true)}>Voltar à tabela padrão</Button>}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- consumo

function UsageTab({ d }: { d: SubscriberDetail }) {
  const measure = useServerFn(measureSubscriberUsage);
  const setPkg = useServerFn(setOrgStoragePackage);
  const refresh = useRefresh(d.org.id);
  const run = (p: Promise<unknown>, ok: string) => p.then(() => { refresh(); toast.success(ok); }).catch((e: Error) => toast.error(e.message));
  const [busy, setBusy] = useState(false);
  const coreAi = d.modules.some((m) => m.code === "core_ai" && m.enabled);
  const st = { quota: d.ai.quota, used: d.ai.used, active: d.ai.active };
  const maxHist = Math.max(1, ...d.ai.history.map((h) => h.units));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section
        title="Consumo de banco e arquivos"
        desc={`Medido em ${dateTimeBR(d.usage.measured_at)}.`}
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => { setBusy(true); void run(measure({ data: { orgId: d.org.id } }), "Consumo medido").finally(() => setBusy(false)); }}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Medir agora
          </Button>
        }
      >
        <div className="space-y-4">
          <Meter icon={Database} label="Banco de dados" used={d.usage.database_mb} limit={d.usage.database_limit_mb} />
          <Meter icon={HardDrive} label="Arquivos" used={d.usage.storage_mb} limit={d.usage.storage_limit_mb} />
          <Field label="Pacote extra">
            <Select
              value={d.org.storage_package ?? "none"}
              onValueChange={(v) => run(setPkg({ data: { organizationId: d.org.id, code: v === "none" ? null : v } }), "Pacote atualizado")}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Só o Plano Core</SelectItem>
                {d.usage.packages.map((p) => <SelectItem key={p.code} value={p.code}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </Section>

      <Section title="Consumo de IA" desc={coreAi ? `Análises do Core AI em ${monthLabelBR()}.` : "O Core AI não está contratado (liberar em Módulos e Core AI)."}>
        {!d.ai.ready ? (
          <p className="text-sm text-muted-foreground">Rode a migração 42 para começar a medir o consumo de IA.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-baseline justify-between">
                <p className="text-2xl font-semibold tabular-nums">{d.ai.used}<span className="text-base font-normal text-muted-foreground"> / {d.ai.quota}</span></p>
                <span className="text-xs text-muted-foreground">{aiPercent(st)}% · {aiLevel(st) === "esgotado" ? "franquia esgotada" : aiLevel(st) === "alerta" ? "perto do limite" : aiLevel(st) === "inativo" ? "pausado" : "dentro da franquia"}</span>
              </div>
              <UsageBar used={d.ai.used} limit={d.ai.quota} className="mt-2 h-2" />
            </div>
            {d.ai.byUser.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Por pessoa no mês</p>
                <ul className="space-y-1 text-sm">
                  {d.ai.byUser.slice(0, 8).map((u) => (
                    <li key={u.name} className="flex justify-between"><span className="truncate">{u.name}</span><span className="tabular-nums">{u.units}</span></li>
                  ))}
                </ul>
              </div>
            )}
            {d.ai.history.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Últimos meses</p>
                <div className="flex h-20 items-end gap-2">
                  {d.ai.history.map((h) => (
                    <div key={h.month} className="flex flex-1 flex-col items-center gap-1">
                      <div className="w-full rounded-t bg-primary/70" style={{ height: `${(h.units / maxHist) * 56 + 4}px` }} title={`${h.units} análises`} />
                      <span className="text-[10px] text-muted-foreground">{h.month}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}

function Meter({ icon: Icon, label, used, limit }: { icon: typeof Database; label: string; used: number; limit: number }) {
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="inline-flex items-center gap-2"><Icon className="h-4 w-4 text-muted-foreground" /> {label}</span>
        <span className="tabular-nums">{mb(used)} <span className="text-muted-foreground">de {mb(limit)}</span></span>
      </div>
      <UsageBar used={used} limit={limit} className="mt-1.5 h-2" />
    </div>
  );
}

// ---------------------------------------------------------------- módulos e Core AI

function ModulesTab({ d }: { d: SubscriberDetail }) {
  const toggle = useServerFn(setOrganizationModule);
  const saveAi = useServerFn(saveAiPlan);
  const refresh = useRefresh(d.org.id);
  const run = (p: Promise<unknown>, ok: string) => p.then(() => { refresh(); toast.success(ok); }).catch((e: Error) => toast.error(e.message));
  const coreAi = d.modules.find((m) => m.code === "core_ai");
  const [quota, setQuota] = useState(String(d.ai.quota));
  const [price, setPrice] = useState(String(d.ai.price));
  const [aiActive, setAiActive] = useState(d.ai.active);
  const [freeUntil, setFreeUntil] = useState(d.ai.freeUntil ?? "");
  useEffect(() => { setQuota(String(d.ai.quota)); setPrice(String(d.ai.price)); setAiActive(d.ai.active); setFreeUntil(d.ai.freeUntil ?? ""); }, [d.ai.quota, d.ai.price, d.ai.active, d.ai.freeUntil]);
  const pkg = AI_PACKAGES.find((p) => String(p.quota) === quota);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Section title="Liberação de módulos" desc="Agenda e tarefas faz parte da base e fica sempre liberada.">
          {d.catalogMissing.length > 0 && (
            <p className="mb-3 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
              Faltam no banco: {d.catalogMissing.map((c) => ORG_MODULE_LABELS[c]).join(", ")}. Rode a migração 42 — até lá eles seguem junto com o CRM.
            </p>
          )}
          <ul className="divide-y">
            {d.modules.map((m) => (
              <li key={m.code} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{ORG_MODULE_LABELS[m.code as CoreModuleCode] ?? m.name}</p>
                  <p className="text-xs text-muted-foreground">{ORG_MODULE_HINTS[m.code as CoreModuleCode]}</p>
                </div>
                <Switch
                  checked={m.enabled}
                  aria-label={`Liberar ${m.name}`}
                  onCheckedChange={(v) => run(toggle({ data: { organization_id: d.org.id, module_id: m.id, enabled: v } }), v ? "Módulo liberado" : "Módulo desligado")}
                />
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <Section title="Plano Core AI" desc="Add-on com franquia mensal de análises. Acabou a franquia, a IA pausa até o mês seguinte.">
        {!coreAi?.enabled && <p className="mb-3 text-sm text-muted-foreground">Ligue o módulo Core AI para a empresa usar a franquia.</p>}
        <div className="space-y-3">
          <Field label="Pacote">
            <Select
              value={pkg ? String(pkg.quota) : "custom"}
              onValueChange={(v) => {
                const p = AI_PACKAGES.find((x) => String(x.quota) === v);
                if (p) { setQuota(String(p.quota)); setPrice(String(p.price)); }
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {AI_PACKAGES.map((p) => <SelectItem key={p.quota} value={String(p.quota)}>{p.quota} análises · {p.price ? brl(p.price) : "incluído"}</SelectItem>)}
                <SelectItem value="custom">Personalizado</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Análises por mês"><Input type="number" min={0} value={quota} onChange={(e) => setQuota(e.target.value)} /></Field>
          <Field label="Valor do add-on (R$/mês)"><Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} disabled={!!pkg} /></Field>
          <Field label="Sem custo até (opcional)"><Input type="date" value={freeUntil} onChange={(e) => setFreeUntil(e.target.value)} /></Field>
          <label className="flex items-center justify-between text-sm">
            Plano ativo
            <Switch checked={aiActive} onCheckedChange={setAiActive} />
          </label>
          <Button
            className="w-full"
            disabled={!d.ai.ready}
            onClick={() =>
              run(
                saveAi({ data: { orgId: d.org.id, monthly_quota: Math.max(0, Math.round(Number(quota) || 0)), price_monthly: Number(price.replace(",", ".")) || 0, active: aiActive, free_until: freeUntil || (d.ai.freeUntil ? null : undefined) } }),
                "Plano Core AI salvo",
              )
            }
          >
            <Sparkles className="mr-2 h-4 w-4" /> Salvar plano Core AI
          </Button>
          {!d.ai.ready && <p className="text-xs text-muted-foreground">Disponível depois da migração 42.</p>}
        </div>
      </Section>
    </div>
  );
}
