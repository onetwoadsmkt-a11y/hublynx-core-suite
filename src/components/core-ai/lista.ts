/**
 * Core AI · listas de leads montadas pelo próprio Core (sem Gemini, sem gastar análise).
 * Entende pedidos como "quais são os leads em reunião realizada", "leads quentes sem próxima ação",
 * "leads do Meta dos últimos 30 dias", "nomes dos ganhos deste mês" e vira filtros para a RPC
 * `core_ai_list_leads` (migração 48). Puro e testado.
 */

export type Catalogo = { funil: string; etapa: string; ganho: boolean; perdido: boolean }[];

export type FiltrosLista = {
  funis?: string[];
  etapas?: string[];
  situacao?: "abertos" | "ganhos" | "perdidos" | "todos";
  temperaturas?: ("quente" | "morno" | "frio" | "nutricao")[];
  origem?: string;
  entrada_dias?: number;
  acao_vencida?: boolean;
  sem_proxima_acao?: boolean;
  parado_dias?: number;
  sem_contato_dias?: number;
  cidade?: string;
  estado?: string;
  valor_min?: number;
  pontuacao_min?: number;
  ordem?: "recentes" | "antigos" | "valor" | "parado" | "proxima_acao" | "nome" | "quentes" | "pontuacao";
  limite?: number;
};

export type LeadLinha = {
  id: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  funil: string | null;
  etapa: string | null;
  situacao: string;
  classificacao: string | null;
  origem: string | null;
  campanha: string | null;
  valor: number | null;
  cidade: string | null;
  estado: string | null;
  entrada: string | null;
  ultimo_contato: string | null;
  proxima_acao: string | null;
  proxima_acao_em: string | null;
  acao_vencida: boolean;
  dias_na_etapa: number | null;
  pontuacao: number | null;
  total: number;
};

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9$\/ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const LISTA =
  /\b(quais|quem sao|quem e|lista|liste|listar|listagem|relacao|relacione|nomes?|mostre|mostra|mostrar|traga|traz|exiba|exibir|exporte|exportar|planilha|me (?:passe|passa|de|da|mande|manda)|quero ver|ver os|ver as)\b/;
const SUJEITO = /\b(leads?|clientes?|contatos?|pessoas?|nomes?|cards?|cartoes|oportunidades|negocios|ganhos|perdidos|quentes|mornos|frios)\b/;

/** A pergunta pede uma lista de leads (e não uma análise ou conversa)? */
export function pedeLista(texto: string): boolean {
  const q = norm(texto);
  if (!q) return false;
  if (/\b(analise|analisar|estrategia|por que|porque|como (?:abordar|melhorar|fazer)|grafico|compare|comparar)\b/.test(q)) return false;
  if (/^(quero|me de|me da|traga|mostre|liste|lista)?\s*(os )?nomes?\.?!?$/.test(q)) return true;
  if (RANKING.test(q) && SUJEITO.test(q)) return true;
  return LISTA.test(q) && SUJEITO.test(q);
}

/** "mais quentes", "melhores leads", "ranking", "maior pontuação": ordena pela classificação e pontuação. */
const RANKING =
  /\b(mais quentes?|mais qualificad[oa]s|melhores leads|melhores oportunidades|leads? prioritari[oa]s|prioridades?|ranking|top leads|maior(?:es)? (?:pontuac(?:ao|oes)|score|nota)|mais pontos)\b/;

/** Pergunta curta que só continua a lista anterior ("quero nomes", "e os quentes?"). */
export function continuaLista(texto: string): boolean {
  const q = norm(texto);
  return q.split(" ").length <= 6 && /^(e |so |somente |apenas |agora |quero |mostre |os |as |nomes?)/.test(q + " ");
}

const PALAVRA_NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12, quinze: 15, trinta: 30, sessenta: 60, noventa: 90 };
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : PALAVRA_NUM[s] ?? NaN);

/** Monta os filtros a partir da pergunta e dos funis/etapas da empresa. */
export function filtrosDaPergunta(texto: string, catalogo: Catalogo = []): FiltrosLista {
  const q = " " + norm(texto) + " ";
  const f: FiltrosLista = {};

  // funis e etapas pelo nome (inteiro; ou o começo do nome com 2+ palavras, ex. "reuniao agendada")
  const funis = [...new Set(catalogo.map((c) => c.funil))].filter((n) => n && q.includes(" " + norm(n) + " "));
  if (funis.length) f.funis = funis;
  const etapas = new Set<string>();
  for (const c of catalogo) {
    const n = norm(c.etapa);
    if (!n || n.length < 3) continue;
    if (q.includes(" " + n + " ") || q.includes(" " + n + "s ")) { etapas.add(c.etapa); continue; }
    const w = n.split(" ");
    if (w.length >= 3) {
      const prefixo = w.slice(0, 2).join(" ");
      if (prefixo.length >= 8 && q.includes(" " + prefixo + " ")) etapas.add(c.etapa);
    }
  }
  // etapa citada é a palavra mais específica: tira a etapa "curta" contida noutra já escolhida
  const lista = [...etapas];
  f.etapas = lista.filter((e) => !lista.some((o) => o !== e && norm(o).includes(norm(e)) && q.includes(" " + norm(o) + " ")));
  if (!f.etapas.length) delete f.etapas;
  const etapaNorm = new Set((f.etapas ?? []).map(norm));

  // situação
  if (/ (ganhos?|ganhas?|vendas? ganhas?|vendid[oa]s|convertid[oa]s|fechad[oa]s|fechamentos?) /.test(q)) f.situacao = "ganhos";
  else if (/ (perdid[oa]s?|descartad[oa]s|perdas) /.test(q)) f.situacao = "perdidos";
  else if (/ (todos os leads|todos|toda a base|base inteira|base toda|inclusive ganhos|incluindo ganhos) /.test(q)) f.situacao = "todos";
  // etapa de ganho/perda citada pelo nome já define a situação
  if (f.etapas?.length && !f.situacao) {
    const tipos = catalogo.filter((c) => f.etapas!.includes(c.etapa));
    if (tipos.length && tipos.every((c) => c.ganho)) f.situacao = "ganhos";
    else if (tipos.length && tipos.every((c) => c.perdido)) f.situacao = "perdidos";
  }

  // temperatura / classificação (nutrição só se não for nome de etapa)
  const temps: FiltrosLista["temperaturas"] = [];
  if (/ quentes? /.test(q)) temps.push("quente");
  if (/ mornos? /.test(q)) temps.push("morno");
  if (/ frios? /.test(q)) temps.push("frio");
  if (/ (nutricao|nutrcao|em nutricao) /.test(q) && ![...etapaNorm].some((e) => e.includes("nutr"))) temps.push("nutricao");
  // "mais quentes" é ranking (todas as classificações, da mais quente para a mais fria), não filtro
  if (/ mais quentes? /.test(q) && !/ (so|somente|apenas) (os )?quentes /.test(q)) temps.splice(temps.indexOf("quente"), 1);
  if (temps.length) f.temperaturas = temps;

  // período de entrada
  const nDias = q.match(/ (\d{1,3}|[a-z]+) dias? /);
  const nMeses = q.match(/ (\d{1,2}|[a-z]+) mes(?:es)? /);
  const nSemanas = q.match(/ (\d{1,2}|[a-z]+) semanas? /);
  const entrou = / (entra(?:ram|ndo)?|novos?|novas?|chegaram|cadastrad[oa]s|criad[oa]s|ultim[oa]s?|nos? ultim[oa]s?|recentes?|desde) /.test(q);
  const paradoCtx = / (parad[oa]s?|sem (?:mexer|movimentar|andar)|na etapa ha|ha mais de) /.test(q);
  const semContatoCtx = / sem (?:contato|retorno|falar|resposta) /.test(q);
  const dias = nDias && !Number.isNaN(num(nDias[1])) ? num(nDias[1])
    : nSemanas && !Number.isNaN(num(nSemanas[1])) ? num(nSemanas[1]) * 7
    : nMeses && !Number.isNaN(num(nMeses[1])) ? num(nMeses[1]) * 30 : NaN;
  if (paradoCtx) f.parado_dias = Number.isNaN(dias) ? 7 : dias;
  else if (semContatoCtx) f.sem_contato_dias = Number.isNaN(dias) ? 7 : dias;
  else if (!Number.isNaN(dias) && (entrou || nDias || nMeses || nSemanas)) f.entrada_dias = Math.min(dias, 3650);
  else if (/ (de )?hoje /.test(q)) f.entrada_dias = 1;
  else if (/ ontem /.test(q)) f.entrada_dias = 2;
  else if (/ (essa|esta|nesta|nessa|da) semana /.test(q)) f.entrada_dias = 7;
  else if (/ (esse|este|neste|nesse|do) mes /.test(q)) f.entrada_dias = new Date().getDate();

  // acompanhamento
  if (/ (acao vencida|acoes vencidas|atrasad[oa]s|vencid[oa]s|tarefa vencida|follow.?up vencido) /.test(q)) f.acao_vencida = true;
  if (/ sem (?:proxima acao|acao|tarefa|agendamento|follow.?up|proximo passo) /.test(q)) f.sem_proxima_acao = true;

  // origem
  const origem = q.match(/ (?:d[oa]|de|via|pelo|pela|vind[oa]s? d[oa]|origem) (meta|facebook|instagram|google|google ads|site|landing|landing page|kommo|indicacao|whatsapp|organico|formulario|tiktok|linkedin|youtube) /);
  if (origem) f.origem = origem[1] === "meta" ? "facebook" : origem[1].replace("google ads", "google").replace("landing page", "landing");
  const campanha = q.match(/ campanha (?:d[eao] )?["“]?([a-z0-9][\w -]{1,40}?)["”]?(?= (?:e|com|sem|que|em|dos?|das?|no|na)\b| ?$)/);
  if (campanha && !f.origem) f.origem = campanha[1].trim();

  // local
  const cidade = q.match(/ cidade (?:de )?([a-z][a-z ]{2,40}?)(?= (?:e|com|sem|que|no|na|em)\b| ?$)/);
  if (cidade) f.cidade = cidade[1].trim();
  const uf = (" " + texto + " ").match(/[\s/(-](AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)[\s)?.,!]/);
  if (uf) f.estado = uf[1];

  // valor mínimo
  const valor = q.match(/ (?:acima de|mais de|maior que|a partir de) r?\$? ?(\d{1,3}(?:[.\s]\d{3})*|\d+)(?: ?(mil|k))? /);
  if (valor && /valor|r\$|mil|reais/.test(q)) f.valor_min = Number(valor[1].replace(/[.\s]/g, "")) * (valor[2] ? 1000 : 1);

  const pmin = q.match(/ (?:pontuacao|score|nota|pontos)(?: (?:acima|maior) (?:de|que)| minima de| a partir de| >=?)? (\d{1,3}) /)
    ?? q.match(/ (?:acima|mais) de (\d{1,3}) (?:pontos|de pontuacao|de score) /);
  if (pmin) f.pontuacao_min = Number(pmin[1]);
  // ordem e quantidade
  const ranking = RANKING.test(q.trim());
  if (/ (maior(?:es)? (?:pontuac(?:ao|oes)|score|nota)|por pontuacao|por score) /.test(q)) f.ordem = "pontuacao";
  else if (ranking) f.ordem = "quentes";
  else if (/ (maior valor|maiores valores|mais valiosos|por valor) /.test(q)) f.ordem = "valor";
  else if (/ (mais antigos|antigos primeiro) /.test(q)) f.ordem = "antigos";
  else if (/ (parados ha mais tempo|mais tempo parados|mais parados) /.test(q)) f.ordem = "parado";
  else if (/ (ordem alfabetica|por nome|a-z) /.test(q)) f.ordem = "nome";
  else if (f.acao_vencida) f.ordem = "proxima_acao";
  else if (f.parado_dias) f.ordem = "parado";
  const top = q.match(/ (?:top|primeiros|primeiras|ultimos|ultimas) (\d{1,4}) /) ?? q.match(/ (\d{1,4}) (?:leads|clientes|contatos|nomes) /);
  if (top) f.limite = Math.min(2000, Number(top[1]));
  else if (f.ordem === "quentes" || f.ordem === "pontuacao") f.limite = 50;
  return f;
}

/** Filtros novos valem; se a pergunta não trouxer nenhum e só continuar, reaproveita os anteriores. */
export function combinar(anterior: FiltrosLista | undefined, novo: FiltrosLista, continuacao: boolean): FiltrosLista {
  if (!anterior || !continuacao) return novo;
  return { ...anterior, ...novo };
}

const TEMP: Record<string, string> = { quente: "Quente", morno: "Morno", frio: "Frio", nutricao: "Nutrição" };
export const rotuloTemp = (t: string | null) => (t ? TEMP[t] ?? t : "");

/** Frase curta com o que foi filtrado ("abertos · etapa REUNIÃO REALIZADA · quentes"). */
export function descreverFiltros(f: FiltrosLista): string {
  const p: string[] = [];
  p.push({ abertos: "em aberto", ganhos: "ganhos", perdidos: "perdidos", todos: "todas as situações" }[f.situacao ?? "abertos"]);
  if (f.funis?.length) p.push("funil " + f.funis.join(", "));
  if (f.etapas?.length) p.push((f.etapas.length > 1 ? "etapas " : "etapa ") + f.etapas.join(", "));
  if (f.temperaturas?.length) p.push(f.temperaturas.map(rotuloTemp).join(" ou "));
  if (f.origem) p.push("origem " + f.origem);
  if (f.entrada_dias) p.push(f.entrada_dias === 1 ? "entraram hoje" : `entraram nos últimos ${f.entrada_dias} dias`);
  if (f.acao_vencida) p.push("com ação vencida");
  if (f.sem_proxima_acao) p.push("sem próxima ação");
  if (f.parado_dias) p.push(`parados há ${f.parado_dias}+ dias na etapa`);
  if (f.sem_contato_dias) p.push(`sem contato há ${f.sem_contato_dias}+ dias`);
  if (f.cidade) p.push("cidade " + f.cidade);
  if (f.estado) p.push(f.estado);
  if (f.valor_min) p.push("valor a partir de R$ " + f.valor_min.toLocaleString("pt-BR"));
  if (f.pontuacao_min) p.push(`pontuação ${f.pontuacao_min}+`);
  if (f.ordem === "quentes") p.push("do mais quente para o mais frio (classificação e depois pontuação)");
  if (f.ordem === "pontuacao") p.push("da maior para a menor pontuação");
  return p.join(" · ");
}

/** Texto da resposta (vai também para o PDF). */
export function resumoLista(f: FiltrosLista, linhas: LeadLinha[]): string {
  const total = linhas[0]?.total ?? 0;
  const filtro = descreverFiltros(f);
  if (!total) return `Nenhum lead encontrado (${filtro}). Tente outra etapa, temperatura ou período.`;
  const mostrando = linhas.length < total ? ` Mostrando os ${linhas.length} primeiros; baixe em Excel/CSV ou peça "top N" para ajustar.` : "";
  const vencidas = linhas.filter((l) => l.acao_vencida).length;
  const extra = vencidas && !f.acao_vencida ? ` ${vencidas} com ação vencida.` : "";
  return `**${total.toLocaleString("pt-BR")} ${total === 1 ? "lead" : "leads"}** · ${filtro}.${extra}${mostrando}\nToque no nome para abrir o card. A lista é montada pelo próprio Core (não gasta análise do Core AI).`;
}
