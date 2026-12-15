import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import coreLogo from "@/assets/core-suite-logo.svg?url";
import coreLogoDark from "@/assets/core-suite-logo-dark.svg?url";
import { toast } from "sonner";
import { goAfterLogin } from "@/lib/auth-redirect";
import { useServerFn } from "@tanstack/react-start";
import { requestSignup } from "@/lib/auth/signup.functions";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Entrar — Core Suite" },
      {
        name: "description",
        content: "Acesse sua conta Core Suite ou cadastre-se para 14 dias de teste.",
      },
      { property: "og:title", content: "Entrar — Core Suite" },
      {
        property: "og:description",
        content: "Acesso seguro ao Core Suite com 14 dias de teste para novas contas.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const FEATURES = [
  { tag: "VENDAS", label: "Funil e próxima ação" },
  { tag: "AGENDA", label: "Tarefas com o Google" },
  { tag: "PROJETOS", label: "Etapas e responsáveis" },
  { tag: "CLIENTE", label: "Portal do cliente" },
];

function AuthPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("login");
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [company, setCompany] = useState("");
  const [website, setWebsite] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const signupFn = useServerFn(requestSignup);
  const confirmed =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("confirmado") === "1";

  useEffect(() => {
    // Listener registrado ANTES da checagem inicial de sessão.
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      goAfterLogin();
    };
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) go();
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) go();
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  async function handleGoogle() {
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });
    if (error) {
      setLoading(false);
      return toast.error(error.message ?? "Não foi possível entrar com o Google.");
    }
    // O redirecionamento para o Google acontece automaticamente.
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      if (/not confirmed/i.test(error.message))
        return toast.error(
          "Seu e-mail ainda não foi confirmado. Abra o link que enviamos (de contato@coresuitecrm.com.br) ou peça um novo.",
          {
            duration: 15000,
            action: {
              label: "Reenviar link",
              onClick: async () => {
                const { error: rErr } = await supabase.auth.resend({
                  type: "signup",
                  email,
                  options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
                });
                if (rErr)
                  toast.error(
                    /seconds|rate/i.test(rErr.message)
                      ? "Aguarde um minuto e peça de novo."
                      : "Não foi possível reenviar agora. Fale com a gente no WhatsApp (12) 98261-8659.",
                  );
                else toast.success(`Enviamos um novo link para ${email}. Veja também o spam.`);
              },
            },
          },
        );
      if (/invalid login credentials/i.test(error.message)) return toast.error("E-mail ou senha incorretos.");
      if (/banned/i.test(error.message))
        return toast.error("Esta conta está inativa. Fale com o Core Suite CRM: WhatsApp (12) 98261-8659.");
      return toast.error(error.message);
    }
    toast.success("Bem-vindo de volta!");
    goAfterLogin();
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const r = await signupFn({ data: { fullName, company, email, website } });
      setSentTo(r.email);
    } catch (err) {
      toast.error((err as Error).message || "Não foi possível criar a conta.");
    } finally {
      setLoading(false);
    }
  }

  async function handleReset() {
    if (!email) return toast.error("Informe seu e-mail para recuperar a senha.");
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) return toast.error(error.message);
    toast.success("Enviamos um link de recuperação para seu e-mail.");
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left panel */}
      <div
        className="hidden lg:flex flex-col justify-between gap-10 p-12 bg-[#071A3D] text-white"
        style={{ background: "linear-gradient(135deg,#071A3D 0%,#0a2557 60%,#00D084 180%)" }}
      >
        <img src={coreLogoDark} width={195} height={56} alt="Core Suite CRM" className="h-14 w-auto self-start" />

        <div className="max-w-lg">
          <h1 className="font-display text-4xl font-semibold leading-tight">
            Venda, projeto e cliente
            <br />
            <span className="text-[#00D084]">num só lugar.</span>
          </h1>
          <p className="mt-4 text-white/80 text-sm leading-relaxed">
            Do primeiro contato à entrega: funil de vendas, agenda, projetos com etapas e
            responsáveis, e um portal para o seu cliente acompanhar tudo. Com a logo e as cores da sua empresa.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-3 max-w-md">
            {FEATURES.map((f) => (
              <div
                key={f.tag}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 backdrop-blur-sm"
              >
                <div className="text-[10px] font-semibold tracking-[0.14em] text-[#00D084]">
                  {f.tag}
                </div>
                <div className="text-sm text-white mt-1">{f.label}</div>
              </div>
            ))}
          </div>
        </div>

        <p className="text-white/65 text-xs">© 2026 Core Suite · Hublynx</p>
      </div>

      {/* Right panel */}
      <div className="flex items-center justify-center p-5 lg:p-8 bg-[#F8FAFC] bg-[url('/core-login-light.webp')] bg-cover bg-center">
        <div className="w-full max-w-lg rounded-2xl bg-background/90 p-5 sm:p-8 shadow-lg shadow-slate-900/5 ring-1 ring-slate-900/5 backdrop-blur-sm">
          <div className="lg:hidden mb-6 flex justify-center">
            <img src={coreLogo} alt="Core Suite CRM" className="logo-on-light h-11 w-auto max-w-full object-contain" />
            <img src={coreLogoDark} alt="Core Suite CRM" className="logo-on-dark h-11 w-auto max-w-full object-contain" />
          </div>

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-2 mb-8">
              <TabsTrigger value="login">Entrar</TabsTrigger>
              <TabsTrigger value="signup">Criar conta</TabsTrigger>
            </TabsList>

            <TabsContent value="login" className="mt-0">
              {confirmed && (
                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  E-mail confirmado! Entre com o e-mail e a <strong>senha provisória</strong> que enviamos. Em seguida você
                  cria a sua senha.
                </div>
              )}
              <h2 className="font-display text-3xl font-semibold text-foreground">
                Bem-vindo de volta!
              </h2>
              <p className="mt-1 text-sm text-[#00D084]">Acesse o seu Core Suite.</p>

              <Button
                type="button"
                variant="outline"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full mt-8 gap-2"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.9z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.4 14.4a7.2 7.2 0 0 1 0-4.6V6.7H1.4a12 12 0 0 0 0 10.8l4-3.1z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0A12 12 0 0 0 1.4 6.7l4 3.1C6.3 6.9 8.9 4.8 12 4.8z"
                  />
                </svg>
                Entrar com Google
              </Button>

              <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> ou{" "}
                <span className="h-px flex-1 bg-border" />
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">E-mail</Label>
                  <Input
                    id="email"
                    type="email"
                    required
                    placeholder="voce@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Senha</Label>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="text-xs text-[#00D084] hover:underline font-medium"
                    >
                      Esqueceu a senha?
                    </button>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full bg-[#00D084] hover:bg-[#00b873] text-white"
                  disabled={loading}
                >
                  {loading ? "Entrando..." : "Entrar"}
                </Button>
              </form>

              <p className="mt-6 text-sm text-center text-muted-foreground">
                Não tem uma conta?{" "}
                <button
                  type="button"
                  onClick={() => setTab("signup")}
                  className="text-[#00D084] font-medium hover:underline"
                >
                  Criar conta
                </button>
              </p>
            </TabsContent>

            <TabsContent value="signup" className="mt-0">
              <h2 className="font-display text-3xl font-semibold text-foreground">
                Crie sua conta
              </h2>
              <p className="mt-1 text-sm text-primary">14 dias de teste com acesso automático.</p>

              {sentTo ? (
                <div className="mt-8 space-y-4 rounded-2xl border bg-card p-5">
                  <p className="text-lg font-semibold">Confira seu e-mail</p>
                  <p className="text-sm text-muted-foreground">
                    Enviamos para <strong className="text-foreground">{sentTo}</strong> o link de confirmação e a sua senha
                    provisória. Confirme o e-mail e entre com essa senha; no primeiro acesso você cria a sua.
                  </p>
                  <p className="text-xs text-muted-foreground">Não chegou? Veja a caixa de spam ou peça de novo em alguns minutos.</p>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setSentTo(null)}>
                      Enviar de novo
                    </Button>
                    <Button
                      type="button"
                      className="bg-[#00D084] text-[#04281A] hover:bg-[#00b873]"
                      onClick={() => {
                        setEmail(sentTo);
                        setPassword("");
                        setSentTo(null);
                        setTab("login");
                      }}
                    >
                      Ir para Entrar
                    </Button>
                  </div>
                </div>
              ) : (
              <form onSubmit={handleSignup} className="space-y-4 mt-8">
                <div className="space-y-2">
                  <Label htmlFor="fn">Nome completo</Label>
                  <Input
                    id="fn"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email2">E-mail</Label>
                  <Input
                    id="email2"
                    type="email"
                    required
                    placeholder="voce@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="company">Nome da empresa</Label>
                  <Input id="company" required value={company} onChange={(e) => setCompany(e.target.value)} />
                </div>
                {/* campo invisível contra robôs */}
                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="hidden"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  name="website"
                />
                <p className="text-xs text-muted-foreground">
                  Você recebe um e-mail da Hublynx com o link de confirmação e uma senha provisória. No primeiro acesso
                  você cria a sua senha.
                </p>
                <Button
                  type="submit"
                  className="w-full bg-[#00D084] hover:bg-[#00b873] text-white"
                  disabled={loading}
                >
                  {loading ? "Criando..." : "Criar conta"}
                </Button>
              </form>
              )}

              <p className="mt-6 text-sm text-center text-muted-foreground">
                Já tem uma conta?{" "}
                <button
                  type="button"
                  onClick={() => setTab("login")}
                  className="text-[#00D084] font-medium hover:underline"
                >
                  Entrar
                </button>
              </p>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
