/**
 * Modo "só consulta" (pagamento atrasado além da tolerância): a empresa vê tudo e exporta,
 * mas não grava. O AccessGate liga a trava; o MutationCache (router.tsx) recusa gravações
 * fora da página de Assinatura, onde o pagamento continua funcionando.
 */
let readOnly = false;

export function setReadOnlyMode(on: boolean) {
  readOnly = on;
}

export function readOnlyBlocked(pathname = typeof window === "undefined" ? "" : window.location.pathname) {
  return readOnly && !/^\/assinatura(\/|$)/.test(pathname);
}

export const READ_ONLY_MESSAGE = "O Core está só para consulta até o pagamento da fatura. Pague em Administração › Assinatura para voltar a gravar.";
