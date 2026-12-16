// 15/12/2026: Core AI — a IA pode devolver um bloco ```grafico {json}``` que o chat desenha e exporta em PDF.
export type TipoGrafico = "barra" | "linha" | "pizza";
export type Grafico = {
  tipo: TipoGrafico;
  titulo: string;
  unidade?: string;
  dados: { nome: string; valor: number }[];
};
export type Parte =
  | { tipo: "texto"; texto: string }
  | { tipo: "grafico"; grafico: Grafico };

const BLOCO = /```\s*(?:grafico|gráfico|chart|json)\s*\n?([\s\S]*?)```/gi;

function numero(v: unknown) {
  if (typeof v === "number") return v;
  const s = String(v ?? "")
    .replace(/[^\d,.-]/g, "")
    .trim();
  if (!s) return NaN;
  // "1.234,56" → 1234.56 ; "1234.56" → 1234.56
  return Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""));
}

export function lerGrafico(bruto: string): Grafico | null {
  try {
    const j = JSON.parse(bruto.trim());
    const tipoBruto = String(j.tipo ?? j.type ?? "barra").toLowerCase();
    const tipo: TipoGrafico = /pizza|pie|rosca|donut/.test(tipoBruto)
      ? "pizza"
      : /linha|line/.test(tipoBruto)
        ? "linha"
        : "barra";
    const lista = Array.isArray(j.dados) ? j.dados : Array.isArray(j.data) ? j.data : [];
    const dados = lista
      .map((d: any) => ({
        nome: String(d?.nome ?? d?.name ?? d?.label ?? "").slice(0, 40),
        valor: numero(d?.valor ?? d?.value ?? d?.qtd),
      }))
      .filter((d: { nome: string; valor: number }) => d.nome && Number.isFinite(d.valor))
      .slice(0, 30);
    if (!dados.length) return null;
    return {
      tipo,
      titulo: String(j.titulo ?? j.title ?? "Gráfico").slice(0, 90),
      unidade: j.unidade ? String(j.unidade).slice(0, 12) : undefined,
      dados,
    };
  } catch {
    return null;
  }
}

export function partesDaResposta(resposta: string): Parte[] {
  const partes: Parte[] = [];
  let ultimo = 0;
  for (const m of resposta.matchAll(BLOCO)) {
    const g = lerGrafico(m[1]);
    if (!g) continue; // bloco json que não é gráfico: fica como texto
    const antes = resposta.slice(ultimo, m.index).trim();
    if (antes) partes.push({ tipo: "texto", texto: antes });
    partes.push({ tipo: "grafico", grafico: g });
    ultimo = (m.index ?? 0) + m[0].length;
  }
  const resto = resposta.slice(ultimo).trim();
  if (resto) partes.push({ tipo: "texto", texto: resto });
  return partes.length ? partes : [{ tipo: "texto", texto: resposta }];
}

export function formatarValor(v: number, unidade?: string) {
  const u = (unidade ?? "").trim();
  if (/^r\$$/i.test(u))
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const n = v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return u === "%" ? n + "%" : u ? n + " " + u : n;
}
