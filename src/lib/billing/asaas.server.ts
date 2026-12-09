/**
 * Cliente da API do Asaas (só no servidor). A chave fica no segredo ASAAS_API_KEY do Lovable;
 * o ambiente sai do prefixo da chave ($aact_prod_ = produção, $aact_hmlg_ = sandbox).
 */

export class AsaasError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export function asaasConfigured() {
  return !!process.env.ASAAS_API_KEY;
}

function base(key: string) {
  return key.startsWith("$aact_prod_") ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
}

export function asaasEnvironment(): "produção" | "sandbox" | null {
  const key = process.env.ASAAS_API_KEY;
  if (!key) return null;
  return key.startsWith("$aact_prod_") ? "produção" : "sandbox";
}

export async function asaas<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const key = process.env.ASAAS_API_KEY;
  if (!key) throw new AsaasError("A cobrança ainda não está configurada (falta a chave do Asaas).");
  const res = await fetch(`${base(key)}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "CoreSuite/1.0 (core.hublynx.com.br)",
      access_token: key,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* resposta sem JSON */
  }
  if (!res.ok) {
    const msg = json?.errors?.map((e: { description?: string }) => e.description).filter(Boolean).join(" ") || `Asaas respondeu ${res.status}.`;
    throw new AsaasError(msg, res.status);
  }
  return json as T;
}

export type AsaasPayment = { id: string; status: string; dueDate: string; invoiceUrl: string; value: number; subscription?: string; externalReference?: string };
