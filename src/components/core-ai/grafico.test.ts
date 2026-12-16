import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { partesDaResposta, formatarValor } from "./grafico";

describe("gráficos do Core AI", () => {
  it("separa texto e gráfico", () => {
    const r = 'Resumo.\n```grafico\n{"tipo":"barra","titulo":"Leads por etapa","unidade":"qtd","dados":[{"nome":"Novo","valor":12},{"nome":"Proposta","valor":"14"}]}\n```\nComo ler: contagem.';
    const p = partesDaResposta(r);
    assert.deepEqual(p.map((x) => x.tipo), ["texto", "grafico", "texto"]);
    assert.equal(p[1].tipo === "grafico" ? p[1].grafico.dados[1].valor : 0, 14);
  });
  it("aceita reais com vírgula e pizza", () => {
    const p = partesDaResposta('```grafico\n{"tipo":"pizza","titulo":"Valor","unidade":"R$","dados":[{"nome":"A","valor":"R$ 1.234,50"}]}\n```');
    assert.equal(p[0].tipo === "grafico" ? p[0].grafico.dados[0].valor : 0, 1234.5);
  });
  it("bloco inválido fica como texto", () => {
    const r = "Veja:\n```grafico\n{quebrado\n```";
    assert.deepEqual(partesDaResposta(r), [{ tipo: "texto", texto: r }]);
  });
  it("formata", () => assert.equal(formatarValor(12.5, "%"), "12,5%"));
});
