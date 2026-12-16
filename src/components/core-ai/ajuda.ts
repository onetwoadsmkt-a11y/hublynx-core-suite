/**
 * Core AI · Central de ajuda no chat: perguntas de "como faço…" são respondidas com os guias da
 * Central de ajuda (src/lib/help/articles.ts), sem IA e sem gastar análise. Puro e testado.
 */
import type { HelpArticle, HelpCategory } from "@/lib/help/articles";
import { norm } from "./lista";

const VERBOS =
  /\b(criar|crio|cadastr\w*|configur\w*|export\w*|import\w*|mover|movo|mudar|mudo|trocar|troco|excluir|excluo|apagar|apago|edit\w*|adicion\w*|incluir|incluo|conect\w*|ligar|ligo|integr\w*|abrir|abro|usar|uso|alter\w*|ger\w*|enviar|envio|mand\w*|agend\w*|remarc\w*|duplic\w*|aplic\w*|liber\w*|convid\w*|compartilh\w*|filtr\w*|busc\w*|achar|acho|encontr\w*|ver|vejo|personaliz\w*|instal\w*|acess\w*|recuper\w*|redefin\w*|desfaz\w*|conclu\w*|marc\w*|anex\w*|baix\w*|imprim\w*|vincul\w*|atribu\w*|transfer\w*|arquiv\w*|reabr\w*|ganh\w*|perd\w*|automat\w*|funciona)\b/;

/** É uma dúvida de uso do sistema ("como faço…", "onde fica…", "passo a passo")? */
export function pedeAjuda(texto: string): boolean {
  const q = norm(texto);
  if (!q) return false;
  if (/\b(central de ajuda|tutorial|passo a passo|manual|me ensina|ensina|duvida de uso)\b/.test(q)) return true;
  if (/^(como|onde|aonde|qual o caminho|o que e o|o que e a|para que serve|pra que serve|nao consigo|nao sei)\b/.test(q))
    return VERBOS.test(q) || /\b(funciona|serve|fica)\b/.test(q);
  return false;
}

const STOP = new Set(
  "como onde aonde que qual quais o a os as um uma de do da dos das no na nos nas em para pra por com sem e eu meu minha faco fazer faz posso consigo consegue nao sei me ensina passo central ajuda tutorial core sistema suite crm isso esse essa este esta tem ter fica serve funciona quero preciso gostaria pode".split(" "),
);
const raiz = (w: string) => w.slice(0, 5);

export type AjudaAchado = { tema: string; temaId: string; artigo: HelpArticle; pontos: number };

/** Guias mais parecidos com a pergunta (palavras do título valem mais que as dos passos). */
export function buscarAjuda(categorias: HelpCategory[], pergunta: string, max = 3): AjudaAchado[] {
  const palavras = [...new Set(norm(pergunta).split(" ").filter((w) => w.length >= 3 && !STOP.has(w)).map(raiz))];
  if (!palavras.length) return [];
  const conta = (texto: string) => {
    const t = new Set(norm(texto).split(" ").map(raiz));
    return palavras.filter((p) => t.has(p)).length;
  };
  const achados: AjudaAchado[] = [];
  for (const c of categorias)
    for (const a of c.articles) {
      const titulo = conta(a.title);
      const resumo = conta(a.summary + " " + c.title);
      const corpo = conta(a.steps.map((s) => s.title + " " + s.text).join(" ") + " " + (a.tips ?? []).join(" "));
      const pontos = titulo * 4 + resumo * 2 + corpo;
      if (titulo + resumo > 0 && pontos >= Math.min(3, palavras.length + 1)) achados.push({ tema: c.title, temaId: c.id, artigo: a, pontos });
    }
  return achados.sort((x, y) => y.pontos - x.pontos).slice(0, max);
}

export const linkAjuda = (temaId: string, artigoId: string) =>
  `/ajuda?tema=${encodeURIComponent(temaId)}&artigo=${encodeURIComponent(artigoId)}`;
