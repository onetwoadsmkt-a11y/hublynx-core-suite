// Resolve references locally before spending an AI unit or sending a question.
const email = /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i;
const phone =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)?\d{4,5}[\s.-]?\d{4}\b/;
const stop =
  /^(?:lead|leads|clientes?|olá|oi|bom|boa|obrigad[oa]|tudo|sim|não|voltar|nova|visão|carteira|desempenho|resultado[s]?|conversão|taxa|relatório|números|campanha[s]?|gargalos?|indicadores?|negociação|condições|reunião|mensagem|conversa|análise|estratégia|melhor|pontuação|etapas|pendências|últim[ao]|próxima|abordagens|ele|ela|dele|dela|este|esta|esse|essa|isso|atual|selecionad[oa]|quente|frio|morno|ideal|qualificado|está|tem|já|com|que|no|na|por|em|para|precisa|pode|sem|do|da|mais|menos|aberto|parado|novo|todos|as|os|meu|minha|próximo|funil|kanban|score|pipeline|scoring|perfil|histórico|histórico de análises|etapa|abordagem|dados|objeções|vendas|contato|uma?|o|a|qual|como|quando|onde|quantos|quais|quem)(?:\s|$)/i;
function term(raw: string) {
  const contact = raw.match(email)?.[0] || raw.match(phone)?.[0];
  if (contact) return contact;
  const name = raw
    .trim()
    .replace(
      /^(?:(?:o|a|os|as|do|da|de|um|uma|pelo|pela|lead|leads|cliente|chamado|chamada|nome|por|favor|com o nome|com nome|com sobrenome|de nome|por nome|chama-se|que se chama|com email|com telefone)\s+)+/i,
      "",
    )
    .split(
      /[,!?;:\n.]|\s+(?:e|para|no|na|em|com|que|já|está|tem|teve|qual|como|por|sobre|precisa|pode|quero|me|do funil|do kanban|foi|há|versus|vs)\b/i,
    )[0]
    .trim();
  return name.length >= 2 &&
    !stop.test(name) &&
    /^[\p{L}'’ -]{2,100}$/u.test(name) &&
    name.split(/\s+/).length <= 7
    ? name
    : "";
}
export function references(text: string): string[] {
  const compare = text.match(
    /\b(?:compare|comparar|compara|comparação entre|diferença entre)\s+(.+?)\s+(?:com|e|versus|vs\.?)\s+(.+)/i,
  );
  if (compare) {
    const pair = compare.slice(1).map(term);
    if (pair.every(Boolean)) return pair;
  }
  const contact = text.match(email)?.[0] || text.match(phone)?.[0];
  if (contact) return [contact];
  const quoted = text.match(/["“]([^"”]+)["”]/)?.[1];
  const ref =
    text.match(
      /\b(?:histórico|historico|análise|analise|resumo|situação|situacao|status|cadastro|informações|informacoes|telefone|ficha|dados|etapa|classificação|score|andamento|contato|retorno)\s+(?:da|do|de|sobre)\s+(.+)/i,
    ) ||
    text.match(/\b(?:lead|cliente|prospect)\s*[:\-]?\s+(.+)/i) ||
    text.match(
      /\b(?:busque|buscar|busca|procure|procurar|pesquise|pesquisar|encontre|localize|consulte|consultar|analise|analisar|analisa|mostre|abra|traga|resuma|sobre|histórico d[aoe]|situação d[aoe]|etapa d[aoe]|ficha d[aoe]|dados d[aoe]|quem é|como está|abordar|em que etapa está)\s+(.+)/i,
    );
  const candidate = term(quoted && ref ? quoted : (ref?.[1] ?? ""));
  if (candidate) return [candidate];
  if (!ref && /^\p{Lu}[\p{Ll}'’-]{2,}$/u.test(text) && term(text)) return [text];
  if (
    !ref &&
    /^\p{Lu}[\p{L}'’-]+(?:\s+(?:de |da |do |dos )?\p{Lu}[\p{L}'’-]+){1,4}\??$/u.test(
      text,
    )
  ) {
    const bare = term(text);
    if (bare) return [bare];
  }
  return [];
}
