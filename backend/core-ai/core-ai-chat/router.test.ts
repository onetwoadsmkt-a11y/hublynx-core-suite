import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blocosDoModulo, limparFiltros, validarPlano } from "./router";

const cat = [
  { funil: "NOVO FUNIL", etapa: "REUNIÃO AGENDADA THAIS" },
  { funil: "NOVO FUNIL", etapa: "cof enviada" },
];

describe("Core AI · roteador", () => {
  it("valida o plano e cai em analisar quando vem algo estranho", () => {
    assert.equal(validarPlano(null, "oi").acao, "analisar");
    assert.equal(validarPlano({ acao: "apagar_tudo" }, "oi").acao, "analisar");
    assert.equal(validarPlano({ acao: "analisar", modulo: "lead" }, "x", [], false).modulo, "geral");
    assert.equal(validarPlano({ acao: "analisar", modulo: "lead" }, "x", [], true).modulo, "lead");
    const p = validarPlano({ acao: "listar_projetos", filtro: "xyz" }, "quais projetos");
    assert.equal(p.filtro, "andamento");
    assert.equal(validarPlano({ acao: "listar_tarefas", filtro: "hoje" }, "t").filtro, "hoje");
    assert.equal(validarPlano({ acao: "buscar_lead", consulta: "Maria Silva" }, "analise a Maria").consulta, "Maria Silva");
  });
  it("limpa filtros: só etapas do catálogo, tipos e limites", () => {
    const f = limparFiltros(
      { etapas: ["reuniao agendada thais", "inventada"], temperaturas: ["quente", "xx"], limite: 99999, ordem: "quentes", acao_vencida: true, estado: "sp", origem: 42, situacao: "talvez" },
      cat,
    );
    assert.deepEqual(f.etapas, ["REUNIÃO AGENDADA THAIS"]);
    assert.deepEqual(f.temperaturas, ["quente"]);
    assert.equal(f.limite, 2000);
    assert.equal(f.ordem, "quentes");
    assert.equal(f.acao_vencida, true);
    assert.equal(f.estado, "SP");
    assert.equal(f.origem, undefined);
    assert.equal(f.situacao, undefined);
  });
  it("cada módulo recebe só os dados dele", () => {
    assert.deepEqual(blocosDoModulo("projetos"), { quadro: false, periodo: false, baseCrm: false, operacao: true, baseEmpresa: false });
    assert.equal(blocosDoModulo("pipeline").operacao, false);
    assert.equal(blocosDoModulo("geral").operacao, true);
  });
});
