import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/configuracoes/")({
  component: SettingsHome,
});
const columns = "name,document,responsible_name,email,phone";
type Company = {
  name: string;
  document: string | null;
  responsible_name: string | null;
  email: string | null;
  phone: string | null;
};
const fields = [
  ["name", "Nome da empresa", "text"],
  ["document", "CNPJ ou CPF", "text"],
  ["responsible_name", "Responsável", "text"],
  ["email", "E-mail da empresa", "email"],
  ["phone", "Telefone", "tel"],
] as const;
const value = (data: FormData, key: string) =>
  String(data.get(key) ?? "").trim();
const card = "rounded-xl border bg-card p-5 sm:p-6 space-y-4 min-w-0";
const label = "block text-sm font-medium space-y-1.5";
function SettingsHome() {
  const { activeOrganization: org, role } = useWorkspace();
  const canEdit = role === "org_admin" || role === "super_admin";
  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">Configurações gerais</h1>
      <div className="grid items-start gap-5 md:grid-cols-2">
        <section className={card}>
          <h2 className="font-semibold">Dados da empresa</h2>
          {org ? (
            <>
              {org.support && (
                <p className="text-sm text-muted-foreground">
                  Alterações aplicadas à empresa em suporte{" "}
                  <strong>{org.name}</strong>.
                </p>
              )}
              {canEdit ? (
                <CompanyForm key={org.id} id={org.id} />
              ) : (
                <p>{org.name}</p>
              )}
              <div className="border-t pt-4 space-y-2 text-sm text-muted-foreground break-words">
                <p>Identificador: {org.slug || "Não informado"}</p>
                <p>Status: {org.status}</p>
                <p>Módulos: {org.modules.join(", ") || "Não informado"}</p>
                <p>
                  Vencimento do teste:{" "}
                  {org.trialExpiresAt
                    ? new Date(org.trialExpiresAt).toLocaleDateString("pt-BR")
                    : "Não aplicável"}
                </p>
              </div>
            </>
          ) : (
            <p>Selecione uma empresa para editar o cadastro.</p>
          )}
        </section>
        <section className={card}>
          <h2 className="font-semibold">Dados da conta</h2>
          <p className="text-sm text-muted-foreground">
            Estes dados pertencem à sua conta de acesso
            {org?.support ? ", mesmo durante o suporte" : ""}.
          </p>
          <PersonalForm />
          <p className="border-t pt-4 text-sm text-muted-foreground">
            Perfil de acesso: {role ?? "Não informado"}
          </p>
        </section>
      </div>
    </main>
  );
}

function CompanyForm({ id }: { id: string }) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const queryKey = ["general-company", id];
  const company = useQuery<Company>({
    queryKey,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("organizations")
        .select(columns)
        .eq("id", id)
        .single();
      if (error || !data) throw new Error("Empresa indisponível");
      return data;
    },
  });
  if (company.isError)
    return (
      <Button variant="outline" onClick={() => company.refetch()}>
        Tentar carregar a empresa novamente
      </Button>
    );
  const row = company.data;
  if (!row) return <p>Carregando empresa…</p>;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || !row) return;
    const fd = new FormData(e.currentTarget);
    if (!value(fd, "name")) return toast.error("Informe o nome da empresa.");
    const patch: Record<string, string | null> = {};
    for (const [field] of fields) {
      const v = value(fd, field);
      if (v !== (row[field] ?? "")) patch[field] = v || null;
    }
    if (!Object.keys(patch).length)
      return toast.info("Nenhuma alteração na empresa.");
    setSaving(true);
    try {
      const { error, data } = await (supabase as any)
        .from("organizations")
        .update(patch)
        .eq("id", id)
        .select(columns)
        .single();
      if (error || !data) throw error;
      qc.setQueryData(queryKey, data);
      void qc.invalidateQueries({ queryKey: ["my-org-access"] });
      toast.success("Cadastro da empresa salvo.");
    } catch {
      toast.error(
        "Não foi possível salvar a empresa. Confira os dados e sua permissão.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={save} autoComplete="off">
      <fieldset disabled={saving} className="space-y-4">
        {fields.map(([field, title, type]) => (
          <label key={field} className={label}>
            <span>{title}</span>
            <Input
              type={type}
              name={field}
              required={field === "name"}
              maxLength={
                field === "phone" ? 32 : field === "document" ? 24 : 200
              }
              defaultValue={row[field] ?? ""}
            />
          </label>
        ))}
        <Button type="submit">{saving ? "Salvando…" : "Salvar empresa"}</Button>
      </fieldset>
    </form>
  );
}

function PersonalForm() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const queryKey = ["settings-current-account"];
  const account = useQuery({
    queryKey,
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      if (error || !user) throw new Error("Conta indisponível");
      const result = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (result.error) throw result.error;
      return {
        id: user.id,
        name: String(
          result.data?.full_name ||
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            "",
        ),
        email: user.email || "",
      };
    },
  });
  if (account.isError)
    return (
      <Button variant="outline" onClick={() => account.refetch()}>
        Tentar carregar a conta novamente
      </Button>
    );
  const me = account.data;
  if (!me) return <p>Carregando conta…</p>;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!me || saving) return;
    const fd = new FormData(e.currentTarget);
    const name = value(fd, "full_name"),
      email = value(fd, "email");
    if (!name || !email) return toast.error("Informe nome e e-mail.");
    const changeEmail = email.toLowerCase() !== me.email.toLowerCase();
    if (!changeEmail && name === me.name)
      return toast.info("Nenhuma alteração na conta.");
    if (
      changeEmail &&
      !window.confirm("Alterar seu e-mail de acesso para " + email + "?")
    )
      return;
    setSaving(true);
    setNotice("");
    let nameSaved = false;
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id !== me.id) throw new Error();
      if (name !== me.name) {
        const { error } = await supabase
          .from("profiles")
          .upsert({ id: me.id, full_name: name }, { onConflict: "id" })
          .select("id")
          .single();
        if (error) throw error;
        nameSaved = true;
        qc.setQueryData(queryKey, { ...me, name });
        void qc.invalidateQueries({ queryKey: ["me"] });
      }
      if (changeEmail) {
        const { data, error } = await supabase.auth.updateUser({ email });
        if (error || !data.user) throw error;
        if (data.user.email?.toLowerCase() !== email.toLowerCase()) {
          setNotice(
            "Confirme a alteração pelos links enviados ao seu e-mail. Até lá, use o endereço atual para entrar.",
          );
          return;
        }
        qc.setQueryData(queryKey, { ...me, name, email });
        void qc.invalidateQueries({ queryKey: ["me"] });
      }
      toast.success("Dados da conta salvos.");
    } catch {
      toast.error(
        nameSaved
          ? "Nome salvo. Não foi possível atualizar o e-mail."
          : "Não foi possível atualizar a conta. Confira os dados e tente novamente.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form key={me.id} onSubmit={save}>
      <fieldset disabled={saving} className="space-y-4">
        <label className={label}>
          <span>Seu nome</span>
          <Input
            name="full_name"
            autoComplete="name"
            required
            maxLength={150}
            defaultValue={me.name}
          />
        </label>
        <label className={label}>
          <span>E-mail de acesso</span>
          <Input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            defaultValue={me.email}
          />
        </label>
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        <Button type="submit">
          {saving ? "Salvando…" : "Salvar minha conta"}
        </Button>
      </fieldset>
    </form>
  );
}
