/**
 * Modelos dos e-mails de autenticação do Supabase com a identidade do Core Suite (puro, testado).
 * O HTML usa tabelas e estilos inline (Gmail, Outlook e celular) e as variáveis do Supabase
 * ({{ .TokenHash }}, {{ .Data.full_name }} …). Central › Configuração de e-mail edita e publica.
 */

export const EMAIL_ORIGIN = "https://acesso.coresuitecrm.com.br";
export const EMAIL_LOGO = `${EMAIL_ORIGIN}/email/core-suite-logo-branco.png`;

export type EmailKind = "confirmation" | "magic_link" | "recovery" | "invite" | "email_change";

export const EMAIL_KINDS: { kind: EmailKind; label: string; when: string; otpType: string }[] = [
  { kind: "confirmation", label: "Confirmação de cadastro", when: "Quem se cadastra pela landing (teste grátis).", otpType: "signup" },
  { kind: "magic_link", label: "Link de acesso", when: "Entrar sem senha e o teste da Central.", otpType: "magiclink" },
  { kind: "recovery", label: "Redefinir senha", when: "Quem clica em “Esqueceu a senha?”.", otpType: "recovery" },
  { kind: "invite", label: "Convite", when: "Convites de usuário feitos pelo Supabase.", otpType: "invite" },
  { kind: "email_change", label: "Troca de e-mail", when: "Quem muda o e-mail da conta.", otpType: "email_change" },
];

/** Campos editáveis de um modelo (a tela monta o HTML a partir deles). */
export type EmailFields = {
  subject: string;
  /** texto pequeno acima do título */
  eyebrow: string;
  /** título; aceita {{nome}} (vira o nome da pessoa ou some) */
  title: string;
  /** parágrafos, separados por linha em branco; aceita {{nome}} e {{empresa}} */
  body: string;
  button: string;
  /** passos "Por onde começar" (um por linha; vazio = sem o bloco) */
  steps: string;
  /** aviso no fim */
  note: string;
};

export const DEFAULT_FIELDS: Record<EmailKind, EmailFields> = {
  confirmation: {
    subject: "Confirme seu e-mail e comece seu teste · Core Suite CRM",
    eyebrow: "Teste grátis · 14 dias",
    title: "Olá{{nome}}! Seu Core está pronto.",
    body: "Falta só confirmar o seu e-mail{{empresa}}.\n\nO botão confirma e já abre o Core. Nas próximas vezes, entre com o seu e-mail e a senha que você criou.",
    button: "Confirmar e entrar no Core",
    steps:
      "Coloque a sua marca — logo e cores da empresa em Configurações › Aparência.\nMonte o seu pipeline — etapas de venda, leads e próxima ação de cada um.\nCrie o primeiro projeto — etapas, equipe e o portal para o seu cliente acompanhar.",
    note: "Se você não fez este cadastro, ignore este e-mail. Nenhuma conta será ativada.",
  },
  magic_link: {
    subject: "Seu link de acesso · Core Suite CRM",
    eyebrow: "Link de acesso",
    title: "Olá{{nome}}!",
    body: "Use o botão abaixo para entrar no Core. O link vale por pouco tempo e funciona uma vez só.",
    button: "Entrar no Core",
    steps: "",
    note: "Se você não pediu este acesso, ignore este e-mail.",
  },
  recovery: {
    subject: "Redefina sua senha · Core Suite CRM",
    eyebrow: "Redefinir senha",
    title: "Vamos criar uma senha nova",
    body: "Recebemos um pedido para redefinir a senha da sua conta no Core.\n\nO botão abre o Core já na tela de nova senha. O link vale por pouco tempo e funciona uma vez só.",
    button: "Criar nova senha",
    steps: "",
    note: "Se você não pediu, ignore este e-mail: sua senha continua a mesma.",
  },
  invite: {
    subject: "Você foi convidado para o Core Suite",
    eyebrow: "Convite",
    title: "Você foi convidado para o Core",
    body: "Uma empresa convidou você para usar o Core Suite CRM: vendas, projetos e clientes num só lugar.",
    button: "Aceitar convite",
    steps: "",
    note: "Se você não esperava este convite, ignore este e-mail.",
  },
  email_change: {
    subject: "Confirme seu novo e-mail · Core Suite CRM",
    eyebrow: "Troca de e-mail",
    title: "Confirme o seu novo e-mail",
    body: "Recebemos um pedido para trocar o e-mail da sua conta no Core para este endereço.",
    button: "Confirmar novo e-mail",
    steps: "",
    note: "Se você não pediu esta troca, ignore este e-mail e avise o administrador da sua empresa.",
  },
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** {{nome}} e {{empresa}} → variáveis do Supabase (somem quando o dado não existe). */
function vars(text: string) {
  return esc(text)
    .replace(/\{\{nome\}\}/g, "{{ if .Data.full_name }}, {{ .Data.full_name }}{{ end }}")
    .replace(/\{\{empresa\}\}/g, "{{ if .Data.company_name }} para liberar o Core da <strong>{{ .Data.company_name }}</strong>{{ end }}");
}

export function emailLink(kind: EmailKind) {
  const type = EMAIL_KINDS.find((k) => k.kind === kind)?.otpType ?? "signup";
  return `${EMAIL_ORIGIN}/auth/callback?token_hash={{ .TokenHash }}&type=${type}`;
}

/** Monta o HTML do e-mail com a identidade do Core. */
export function buildEmailHtml(kind: EmailKind, f: EmailFields): string {
  const link = emailLink(kind);
  const paragraphs = f.body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p, i, all) => `<p style="margin:0 0 ${i === all.length - 1 ? 26 : 14}px;font-size:16px;line-height:1.6;color:#33415C;">${vars(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n            ");
  const steps = f.steps
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const stepRows = steps
    .map((s, i) => {
      const [head, ...rest] = s.split(" — ");
      const text = rest.length ? `<strong style="color:#071A3D;">${esc(head ?? "")}</strong> — ${esc(rest.join(" — "))}` : esc(s);
      const last = i === steps.length - 1;
      return `<tr>
                      <td width="34" valign="top" style="padding:0 0 ${last ? 0 : 12}px;"><span style="display:inline-block;width:24px;height:24px;line-height:24px;border-radius:12px;background:#071A3D;color:#FFFFFF;font-size:12px;font-weight:bold;text-align:center;">${i + 1}</span></td>
                      <td valign="top" style="padding:2px 0 ${last ? 0 : 12}px;font-size:14px;line-height:1.5;color:#33415C;">${text}</td>
                    </tr>`;
    })
    .join("\n                    ");
  const stepsBlock = steps.length
    ? `
        <tr>
          <td style="padding:28px 36px 8px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F6F8F7;border-radius:14px;">
              <tr>
                <td style="padding:22px 24px;color:#071A3D;">
                  <p style="margin:0 0 14px;font-size:15px;font-weight:bold;">Por onde começar</p>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                    ${stepRows}
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>`
    : "";

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(f.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#EEF2F5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF2F5;">
  <tr>
    <td align="center" style="padding:32px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:18px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;">
        <tr>
          <td style="background:#071A3D;padding:28px 36px;">
            <img src="${EMAIL_LOGO}" width="207" height="50" alt="Core Suite CRM" style="display:block;border:0;outline:none;width:207px;height:50px;">
          </td>
        </tr>
        <tr>
          <td style="height:5px;line-height:5px;font-size:0;background:#00D084;">&nbsp;</td>
        </tr>
        <tr>
          <td style="padding:36px 36px 8px;color:#071A3D;">
            ${f.eyebrow.trim() ? `<p style="margin:0 0 6px;font-size:13px;font-weight:bold;letter-spacing:1px;color:#00875A;text-transform:uppercase;">${esc(f.eyebrow)}</p>` : ""}
            <h1 style="margin:0 0 16px;font-size:26px;line-height:1.25;font-weight:bold;color:#071A3D;">${vars(f.title)}</h1>
            ${paragraphs}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="center" bgcolor="#00D084" style="border-radius:12px;">
                  <a href="${link}" target="_blank" style="display:inline-block;padding:16px 30px;font-size:16px;font-weight:bold;color:#071A3D;text-decoration:none;border-radius:12px;">${esc(f.button)}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>${stepsBlock}
        <tr>
          <td style="padding:20px 36px 32px;font-size:13px;line-height:1.6;color:#5B6B84;">
            O botão não abriu? Copie e cole este endereço no navegador:<br>
            <a href="${link}" style="color:#00875A;word-break:break-all;">${link.replace("&", "&amp;")}</a>${f.note.trim() ? `<br><br>
            ${esc(f.note)}` : ""}
          </td>
        </tr>
        <tr>
          <td style="background:#071A3D;padding:22px 36px;color:#A9B6CC;font-size:12px;line-height:1.7;">
            <strong style="color:#FFFFFF;">Core Suite CRM</strong> · Venda, projeto e cliente num só lugar.<br>
            <a href="https://coresuitecrm.com.br" style="color:#7CE8BF;text-decoration:none;">coresuitecrm.com.br</a> &nbsp;·&nbsp;
            <a href="https://wa.me/5512982618659" style="color:#7CE8BF;text-decoration:none;">WhatsApp (12) 98261-8659</a> &nbsp;·&nbsp;
            <a href="mailto:contato@coresuitecrm.com.br" style="color:#7CE8BF;text-decoration:none;">contato@coresuitecrm.com.br</a>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** Prévia: troca as variáveis do Supabase por dados de exemplo. */
export function previewHtml(html: string, sample = { name: "Mariana", company: "Empresa Exemplo" }) {
  return html
    .replace(/\{\{ if \.Data\.full_name \}\}(.*?)\{\{ end \}\}/g, (_m, inner: string) => inner.replace(/\{\{ \.Data\.full_name \}\}/g, sample.name))
    .replace(/\{\{ if \.Data\.company_name \}\}(.*?)\{\{ end \}\}/g, (_m, inner: string) => inner.replace(/\{\{ \.Data\.company_name \}\}/g, sample.company))
    .replace(/\{\{ \.TokenHash \}\}/g, "exemplo")
    .replace(/\{\{[^}]*\}\}/g, "");
}

/** Nomes dos campos na API de gestão do Supabase. */
export function managementKeys(kind: EmailKind) {
  return { subject: `mailer_subjects_${kind}`, content: `mailer_templates_${kind}_content` };
}
