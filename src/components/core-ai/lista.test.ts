import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { combinar, continuaLista, descreverFiltros, filtrosDaPergunta, pedeLista, resumoLista, type Catalogo } from "./lista";

const cat: Catalogo = [
  { funil: "NOVO FUNIL", etapa: "nutrição", ganho: false, perdido: false },
  { funil: "NOVO FUNIL", etapa: "reunião realizada", ganho: false, perdido: false },
  { funil: "NOVO FUNIL", etapa: "REUNIÃO AGENDADA THAIS", ganho: false, perdido: false },
  { funil: "NOVO FUNIL", etapa: "cof enviada", ganho: false, perdido: false },
  { funil: "NOVO FUNIL", etapa: "Contrato assinado", ganho: true, perdido: false },
  { funil: "NOVO FUNIL", etapa: "Perdido", ganho: false, perdido: true },
];

describe("Core AI · lista de leads", () => {
  it("reconhece pedido de lista e não confunde com análise", () => {
    assert.ok(pedeLista("QUAIS SAO OS LEADS?"));
    assert.ok(pedeLista("QUERO NOMES"));
    assert.ok(pedeLista("liste os leads quentes da reunião realizada"));
    assert.ok(pedeLista("me passe os nomes dos ganhos deste mês"));
    assert.ok(!pedeLista("Onde há mais ações vencidas no Kanban?"));
    assert.ok(!pedeLista("qual a melhor estratégia para os leads quentes?"));
    assert.ok(!pedeLista("faça um gráfico dos leads por origem"));
    assert.ok(continuaLista("QUERO NOMES"));
    assert.ok(continuaLista("e os quentes?"));
  });
  it("etapas pelo nome, inclusive o começo do nome", () => {
    assert.deepEqual(filtrosDaPergunta("quais leads estão em reunião realizada?", cat).etapas, ["reunião realizada"]);
    assert.deepEqual(filtrosDaPergunta("leads em reunião agendada", cat).etapas, ["REUNIÃO AGENDADA THAIS"]);
    const n = filtrosDaPergunta("leads da nutrição", cat);
    assert.deepEqual(n.etapas, ["nutrição"]);
    assert.equal(n.temperaturas, undefined);
    assert.equal(filtrosDaPergunta("quem está em contrato assinado", cat).situacao, "ganhos");
  });
  it("temperatura, período, acompanhamento e origem", () => {
    const f = filtrosDaPergunta("leads quentes do Meta dos últimos 30 dias sem próxima ação", cat);
    assert.deepEqual(f.temperaturas, ["quente"]);
    assert.equal(f.entrada_dias, 30);
    assert.equal(f.sem_proxima_acao, true);
    assert.equal(f.origem, "facebook");
    assert.equal(filtrosDaPergunta("leads parados há 15 dias", cat).parado_dias, 15);
    assert.equal(filtrosDaPergunta("leads sem contato há duas semanas", cat).sem_contato_dias, 14);
    assert.equal(filtrosDaPergunta("leads com ação vencida", cat).acao_vencida, true);
    assert.equal(filtrosDaPergunta("todos os leads", cat).situacao, "todos");
    assert.equal(filtrosDaPergunta("leads perdidos de SP", cat).estado, "SP");
    assert.equal(filtrosDaPergunta("top 20 leads de maior valor", cat).limite, 20);
  });
  it("mais quentes = ranking pela classificação e pontuação", () => {
    assert.ok(pedeLista("leads mais quentes"));
    assert.ok(pedeLista("quais são os leads mais quentes de acordo com a classificação?"));
    const f = filtrosDaPergunta("quais são os leads mais quentes?", cat);
    assert.equal(f.ordem, "quentes");
    assert.equal(f.temperaturas, undefined);
    assert.equal(f.limite, 50);
    assert.equal(filtrosDaPergunta("top 10 leads mais quentes da reunião realizada", cat).limite, 10);
    assert.deepEqual(filtrosDaPergunta("top 10 leads mais quentes da reunião realizada", cat).etapas, ["reunião realizada"]);
    assert.deepEqual(filtrosDaPergunta("liste só os quentes mais quentes", cat).temperaturas, ["quente"]);
    const p = filtrosDaPergunta("leads com pontuação acima de 70", cat);
    assert.equal(p.pontuacao_min, 70);
    assert.equal(filtrosDaPergunta("leads com maior pontuação", cat).ordem, "pontuacao");
    assert.match(descreverFiltros(f), /do mais quente para o mais frio/);
  });
  it("continuação reaproveita os filtros", () => {
    const antes = filtrosDaPergunta("leads em cof enviada", cat);
    assert.deepEqual(combinar(antes, filtrosDaPergunta("quero nomes", cat), true).etapas, ["cof enviada"]);
    assert.deepEqual(combinar(antes, filtrosDaPergunta("e os quentes?", cat), true).temperaturas, ["quente"]);
  });
  it("resumo", () => {
    assert.match(descreverFiltros({ etapas: ["cof enviada"], acao_vencida: true }), /em aberto · etapa cof enviada · com ação vencida/);
    assert.match(resumoLista({}, []), /Nenhum lead/);
  });
});
