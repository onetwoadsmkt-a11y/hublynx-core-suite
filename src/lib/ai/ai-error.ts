/** Mensagem clara para falhas da função analyze-lead (mostra o motivo que o servidor devolveu). */
export async function coreAiErrorMessage(error: unknown): Promise<string> {
  let reason = "";
  let status = 0;
  try {
    const res = (error as { context?: Response })?.context;
    if (res && typeof res.json === "function") {
      status = res.status;
      const body = await res.clone().json().catch(() => null);
      reason = typeof body?.error === "string" ? body.error : "";
    }
  } catch {
    /* sem detalhes */
  }
  if (/Gemini não configurado/i.test(reason)) return "Core AI sem chave do Gemini (segredo GEMINI_API_KEY da função analyze-lead).";
  if (/Gemini indispon[ií]vel \((\d+)\)/i.test(reason)) {
    const code = reason.match(/\((\d+)\)/)?.[1];
    if (code === "429") return "O Gemini recusou por limite de uso (429). Tente mais tarde ou confira a cota da chave no Google AI Studio.";
    if (code === "400" || code === "403") return `A chave do Gemini foi recusada (${code}). Confira a GEMINI_API_KEY no Supabase.`;
    return `Gemini indisponível (${code}). Tente de novo em instantes.`;
  }
  if (/modelos Gemini/i.test(reason)) return "Não foi possível consultar os modelos do Gemini (chave inválida ou serviço fora).";
  if (/Funil não autorizado/i.test(reason)) return "O Core AI ainda só analisa leads dos pipelines liberados da Valesafe.";
  if (/Lead indispon/i.test(reason)) return "O Core AI ainda não está liberado para os leads desta empresa.";
  if (/ICP/i.test(reason)) return "Falta o ICP na base do Core AI para fazer a análise.";
  if (/Sess[aã]o inv/i.test(reason) || status === 401) return "Sua sessão expirou. Entre de novo e tente outra vez.";
  if (reason) return `Core AI: ${reason}.`;
  if (status === 404) return "A função analyze-lead não está publicada no Supabase.";
  return "Não foi possível gerar a análise. Tente novamente.";
}
