import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { listOrganizations } from "@/lib/platform/platform.functions";
import { CORE_MODULES, ORG_MODULE_LABELS } from "@/lib/org/modules-map";
import type { NewSubscriberInput } from "@/lib/org/access-rules";
import { ALL_CAPABILITIES, CAPABILITY_LABELS } from "@/lib/subscriptions/capabilities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Novo assinante: cria a conta e a liga a uma empresa (nova ou existente) com os módulos. */
export function CapabilityPicker({
  value, onChange,
}: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {ALL_CAPABILITIES.map((c) => (
        <label key={c} className="flex items-center gap-2 rounded-md border p-2 text-sm">
          <Checkbox
            checked={value.includes(c)}
            onCheckedChange={(v) =>
              onChange(v ? [...value, c] : value.filter((x) => x !== c))
            }
          />
          {CAPABILITY_LABELS[c]}
        </label>
      ))}
    </div>
  );
}

export function NewSubscriberDialog({
  onCreate, pending,
}: {
  onCreate: (v: NewSubscriberInput) => Promise<unknown>;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountName, setAccountName] = useState("");
  const [plan, setPlan] = useState("comercial");
  const [price, setPrice] = useState("0");
  const [caps, setCaps] = useState<NewSubscriberInput["capabilities"]>(["hub", "comercial", "configuracoes"]);
  const [organizationId, setOrganizationId] = useState("new");
  const [organizationName, setOrganizationName] = useState("");
  const [role, setRole] = useState<NewSubscriberInput["role"]>("user");
  const [moduleCodes, setModuleCodes] = useState<NewSubscriberInput["moduleCodes"]>([]);
  const organizationsFn = useServerFn(listOrganizations);
  const { data: companyData, isError: companyError } = useQuery({ queryKey: ["new-account-organizations"], queryFn: () => organizationsFn(), enabled: open, staleTime: 60_000 });
  const selected = companyData?.organizations.find((o) => o.id === organizationId);
  const available = CORE_MODULES.filter((code) => organizationId === "new" || selected?.modules.includes(code));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus className="mr-2 h-4 w-4" /> Novo assinante</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Novo assinante</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Label>Empresa</Label>
          <Select value={organizationId} onValueChange={(v) => { setOrganizationId(v); setModuleCodes([]); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="new">Criar nova empresa</SelectItem>{companyData?.organizations.filter((o) => ["active", "trial"].includes(o.status)).map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
          </Select>
          {companyError && <p className="text-sm text-destructive">Não foi possível carregar empresas. Tente novamente.</p>}
          {organizationId === "new" && <Input aria-label="Nome da nova empresa" placeholder="Nome da nova empresa" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} />}
          <Label>Papel na empresa</Label>
          <Select value={role} onValueChange={(v) => { if (v === "user" || v === "org_admin" || v === "guest") setRole(v); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="user">Usuário</SelectItem><SelectItem value="org_admin">Administrador da empresa</SelectItem><SelectItem value="guest">Convidado</SelectItem></SelectContent></Select>
          <Label>{organizationId === "new" ? "Módulos da nova empresa" : "Módulos permitidos ao usuário"}</Label>
          <div className="flex flex-wrap gap-3">{available.map((code) => <label key={code} className="flex items-center gap-2 text-sm"><Checkbox checked={moduleCodes.includes(code)} onCheckedChange={(checked) => setModuleCodes(checked === true ? [...moduleCodes, code] : moduleCodes.filter((c) => c !== code))} />{ORG_MODULE_LABELS[code]}</label>)}</div>
        </div>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Nome da conta</Label>
            <Input value={accountName} onChange={(e) => setAccountName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>E-mail</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Senha</Label>
              <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Plano</Label>
              <Input value={plan} onChange={(e) => setPlan(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Mensalidade (R$)</Label>
              <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Áreas liberadas</Label>
            <CapabilityPicker value={caps} onChange={(values) => setCaps(values as NewSubscriberInput["capabilities"])} />
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={pending || !email || password.length < 6 || !accountName || (organizationId === "new" && !organizationName) || companyError}
            onClick={async () => {
              try {
                await onCreate({ email, password, accountName, plan, priceMonthly: Number(price) || 0, capabilities: caps,
                  ...(organizationId === "new" ? { organizationName } : { organizationId }), role, moduleCodes,
                });
                setPassword(""); setEmail(""); setOpen(false);
              } catch { /* Keep the form available on failure; mutation reports the error. */ }
            }}
          >
            Criar conta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

