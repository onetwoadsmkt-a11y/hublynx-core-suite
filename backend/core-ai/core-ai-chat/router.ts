/**
 * Core AI · roteador (16/12/2026). Antes de responder, a IA lê a pergunta + a conversa + o estado
 * (última lista, lead selecionado, último módulo) e escolhe a ferramenta:
 *   listar_leads · listar_projetos · listar_tarefas · ajuda · buscar_lead  → o próprio Core executa
 *   analisar (com módulo)                                                    → a IA responde com só os dados do módulo
 * Nomes e contatos de leads nunca entram aqui: as listas são montadas pelo Core no navegador.
 * Puro (sem Deno), testado em router.test.ts.
 */

export const ACOES = ["listar_leads", "listar_projetos", "listar_tarefas", "ajuda", "buscar_lead", "analisar"] as const;
export const MODULOS = ["geral", "dashboard", "pipeline", "projetos", "tarefas", "agenda", "equipe", "lead", "conversa"] as const;
export const FILTRO_PROJETOS = ["andamento", "atrasados", "concluidos", "pausados", "aguardando_cliente", "planejamento", "todos"] as const;
export const FILTRO_TAREFAS = ["atrasadas", "hoje", "cliente", "sem_prazo", "sem_responsavel", "semana", "abertas"] as const;
const ORDENS = ["recentes", "antigos", "valor", "parado", "proxima_acao", "nome", "quentes", "pontuacao"];
const TEMPS = ["quente", "morno", "frio", "nutricao"];

export type Acao = (typeof ACOES)[number];
export type Modulo = (typeof MODULOS)[number];
export type Plano = {
  acao: Acao;
  modulo: Modulo;
  filtros?: Record<string, unknown>;
  filtro?: string;
  consulta?: string;
  pergunta_entendida: string;
};

export const INSTRUCAO_ROTEADOR = `Você é o roteador do Core AI, assistente do Core Suite CRM (vendas/leads no Kanban, projetos com etapas e tarefas, agenda, central de ajuda).
Leia a pergunta, o histórico e o estado da conversa e devolva SÓ um JSON com:
{"acao": ..., "modulo": ..., "filtros": {...}, "filtro": "...", "consulta": "...", "pergunta_entendida": "..."}

acao:
- "listar_leads": o usuário quer VER leads/pessoas/nomes/contatos (quais, quem, liste, nomes, mostre, exporte, top N, ranking de leads). Preencha "filtros".
- "listar_projetos": quer ver a lista de projetos (quais projetos, projetos atrasados…). "filtro" ∈ ${FILTRO_PROJETOS.join(", ")}.
- "listar_tarefas": quer ver a lista de tarefas (quais tarefas, tarefas atrasadas, de hoje…). "filtro" ∈ ${FILTRO_TAREFAS.join(", ")}.
- "ajuda": dúvida de COMO USAR o sistema (como faço, onde fica, passo a passo, como configurar/criar/exportar). "consulta" = assunto em poucas palavras.
- "buscar_lead": quer analisar/falar de UM lead específico pelo nome, telefone ou e-mail e não há lead selecionado (ou é outro). "consulta" = o nome/telefone/e-mail citado.
- "analisar": qualquer análise, diagnóstico, estratégia, número, comparação, gráfico, explicação ou conversa. Preencha "modulo".

modulo (para analisar): geral (varredura/visão geral de tudo), dashboard, pipeline (funil/kanban/etapas/conversão/origens/campanhas/perfil dos formulários), projetos, tarefas (inclui atrasadas e do projeto), agenda (agendamentos e compromissos), equipe (desempenho por pessoa), lead (há lead selecionado e a pergunta é sobre ele), conversa (assunto geral, vendas, objeções, sem dados do sistema).

filtros (listar_leads; use só o que a pergunta pede):
- funis: [nomes exatos do catálogo]; etapas: [nomes exatos do catálogo — escolha a etapa do catálogo que corresponde ao que foi dito, ex.: "reunião agendada" → "REUNIÃO AGENDADA THAIS"]
- situacao: abertos (padrão) | ganhos | perdidos | todos
- temperaturas: [${TEMPS.join(", ")}]
- origem: texto (facebook para Meta/Instagram, google, site, kommo, indicação, nome da campanha)
- entrada_dias: N (entraram nos últimos N dias; "este mês" = dia do mês de hoje; "hoje" = 1)
- acao_vencida: true | sem_proxima_acao: true | parado_dias: N | sem_contato_dias: N
- cidade, estado (UF), valor_min, pontuacao_min
- ordem: ${ORDENS.join(" | ")} ("mais quentes"/"melhores"/"prioritários" = quentes, sem filtrar temperatura)
- limite: N (padrão 300; "top N" = N; ranking sem número = 50)

Regras de contexto:
- Perguntas curtas de continuação ("e desses?", "só os quentes", "agora os perdidos", "e em reunião?", "quero nomes", "mostra a lista") continuam o assunto do estado/histórico: se a última lista foi de leads, mantenha os filtros dela (estado.ultima_lista.filtros) e só acrescente ou troque o que foi pedido.
- "Esses", "eles", "desses" se referem à última lista ou ao último assunto.
- Leads (pessoas no Kanban) NÃO são projetos. Projeto = obra/implantação com etapas e tarefas.
- Use o glossário da empresa para entender termos internos.
- pergunta_entendida: reescreva a pergunta completa e sem ambiguidade, em português, já com o contexto (ex.: "Quais leads quentes estão na etapa cof enviada sem próxima ação?").`;

const txt = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined;
};

/** Filtros válidos para core_ai_list_leads; etapas/funis só os que existem no catálogo. */
export function limparFiltros(f: unknown, catalogo: { funil: string; etapa: string }[] = []): Record<string, unknown> {
  const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const casar = (lista: unknown, nomes: string[]) => {
    if (!Array.isArray(lista)) return [];
    const mapa = new Map(nomes.map((n) => [norm(n), n]));
    return [...new Set(lista.map((x) => mapa.get(norm(String(x)))).filter(Boolean) as string[])];
  };
  const etapas = casar(o.etapas, catalogo.map((c) => c.etapa));
  if (etapas.length) out.etapas = etapas;
  const funis = casar(o.funis, catalogo.map((c) => c.funil));
  if (funis.length) out.funis = funis;
  if (["abertos", "ganhos", "perdidos", "todos"].includes(String(o.situacao))) out.situacao = o.situacao;
  if (Array.isArray(o.temperaturas)) {
    const t = o.temperaturas.map((x) => norm(String(x)).replace("nutricao", "nutricao")).filter((x) => TEMPS.includes(x));
    if (t.length) out.temperaturas = [...new Set(t)];
  }
  for (const k of ["origem", "cidade"]) if (txt(o[k], 60)) out[k] = txt(o[k], 60);
  if (/^[A-Za-z]{2}$/.test(txt(o.estado))) out.estado = txt(o.estado).toUpperCase();
  const n = {
    entrada_dias: num(o.entrada_dias, 1, 3650),
    parado_dias: num(o.parado_dias, 1, 3650),
    sem_contato_dias: num(o.sem_contato_dias, 1, 3650),
    valor_min: num(o.valor_min, 0, 1e10),
    pontuacao_min: num(o.pontuacao_min, 0, 1000),
    limite: num(o.limite, 1, 2000),
  };
  for (const [k, v] of Object.entries(n)) if (v !== undefined) out[k] = v;
  if (o.acao_vencida === true) out.acao_vencida = true;
  if (o.sem_proxima_acao === true) out.sem_proxima_acao = true;
  if (ORDENS.includes(String(o.ordem))) out.ordem = o.ordem;
  return out;
}

/** Valida o JSON do roteador; qualquer coisa estranha vira "analisar" (nunca quebra a conversa). */
export function validarPlano(bruto: unknown, pergunta: string, catalogo: { funil: string; etapa: string }[] = [], temLead = false): Plano {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  let acao = (ACOES as readonly string[]).includes(String(o.acao)) ? (o.acao as Acao) : "analisar";
  let modulo = (MODULOS as readonly string[]).includes(String(o.modulo)) ? (o.modulo as Modulo) : temLead ? "lead" : "geral";
  if (modulo === "lead" && !temLead) modulo = "geral";
  const plano: Plano = { acao, modulo, pergunta_entendida: txt(o.pergunta_entendida, 600) || pergunta };
  if (acao === "listar_leads") plano.filtros = limparFiltros(o.filtros, catalogo);
  if (acao === "listar_projetos") plano.filtro = (FILTRO_PROJETOS as readonly string[]).includes(String(o.filtro)) ? String(o.filtro) : "andamento";
  if (acao === "listar_tarefas") plano.filtro = (FILTRO_TAREFAS as readonly string[]).includes(String(o.filtro)) ? String(o.filtro) : "atrasadas";
  if (acao === "ajuda" || acao === "buscar_lead") {
    plano.consulta = txt(o.consulta, 120) || pergunta.slice(0, 120);
    if (acao === "buscar_lead" && plano.consulta.length < 2) acao = plano.acao = "analisar";
  }
  return plano;
}

/** Quais blocos de dados cada módulo precisa (a IA recebe só o que importa para a pergunta). */
export function blocosDoModulo(m: Modulo) {
  const tudo = { quadro: true, periodo: true, baseCrm: true, operacao: true, baseEmpresa: true };
  switch (m) {
    case "dashboard":
    case "pipeline":
      return { quadro: true, periodo: true, baseCrm: true, operacao: false, baseEmpresa: true };
    case "projetos":
    case "tarefas":
    case "agenda":
      return { quadro: false, periodo: false, baseCrm: false, operacao: true, baseEmpresa: false };
    case "equipe":
      return { quadro: false, periodo: true, baseCrm: true, operacao: true, baseEmpresa: false };
    case "conversa":
      return { quadro: false, periodo: false, baseCrm: false, operacao: false, baseEmpresa: true };
    default:
      return tudo;
  }
}
