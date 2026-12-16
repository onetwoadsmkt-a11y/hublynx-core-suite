import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { montarProjetos, montarTarefas, pedeOperacao } from "./operacao";

const agora = new Date("2026-12-15T15:00:00-03:00");
const projetos = [
  { id: "p1", name: "Loja Joinville", status: "ativo", progress: 40, due_date: "2026-12-20", manager_id: "u1" },
  { id: "p2", name: "Loja Centro", status: "concluido", progress: 100, due_date: "2026-11-01", manager_id: null },
  { id: "p3", name: "Loja Norte", status: "aguardando_cliente", progress: 70, due_date: "2026-12-10", manager_id: null },
];
const tarefas = [
  { id: "t1", title: "Instalar prateleiras", status: "pendente", due_date: "2026-12-12T00:00:00.000Z", project_id: "p1", assignee_id: "u1", responsible_type: "equipe" },
  { id: "t2", title: "Enviar documentos", status: "pendente", due_date: "2026-12-15T00:00:00.000Z", project_id: "p3", assignee_id: null, responsible_type: "cliente" },
  { id: "t3", title: "Aprovar layout", status: "pendente", due_date: "2026-12-14T00:00:00.000Z", project_id: "p3", assignee_id: null, responsible_type: "cliente" },
  { id: "t4", title: "Feita", status: "concluido", due_date: "2026-12-01T00:00:00.000Z", project_id: "p1", assignee_id: "u1" },
];

describe("Core AI · projetos e tarefas", () => {
  it("entende o pedido", () => {
    assert.deepEqual(pedeOperacao("quais projetos ainda estão em andamento?"), { tipo: "projetos", filtro: "andamento" });
    assert.deepEqual(pedeOperacao("quais projetos estão atrasados?"), { tipo: "projetos", filtro: "atrasados" });
    assert.deepEqual(pedeOperacao("quais tarefas estão atrasadas?"), { tipo: "tarefas", filtro: "atrasadas" });
    assert.deepEqual(pedeOperacao("mostre as tarefas de hoje"), { tipo: "tarefas", filtro: "hoje" });
    assert.equal(pedeOperacao("analise os projetos"), null);
    assert.equal(pedeOperacao("quais leads estão quentes"), null);
    assert.equal(pedeOperacao("quais leads têm tarefas atrasadas"), null);
  });
  it("monta projetos com atraso pela regra do Core", () => {
    const r = montarProjetos(projetos, tarefas, { u1: "Thais" }, "andamento", agora);
    // empate em atrasadas → prazo mais próximo primeiro
    assert.deepEqual(r.map((p) => p.nome), ["Loja Norte", "Loja Joinville"]);
    assert.equal(r[1].atrasadas, 1);
    assert.equal(r[1].gestor, "Thais");
    assert.equal(r[0].atrasadasCliente, 1);
    assert.equal(r[0].hoje, 1);
    assert.equal(r[0].prazoVencido, true);
    assert.equal(montarProjetos(projetos, tarefas, {}, "concluidos", agora).length, 1);
  });
  it("monta tarefas atrasadas e de hoje", () => {
    const atr = montarTarefas(tarefas, { p1: "Loja Joinville", p3: "Loja Norte" }, { u1: "Thais" }, "atrasadas", agora);
    assert.deepEqual(atr.map((t) => t.id), ["t1", "t3"]);
    assert.equal(atr[0].atrasoDias, 3);
    assert.equal(atr[0].responsavel, "Thais");
    assert.deepEqual(montarTarefas(tarefas, {}, {}, "hoje", agora).map((t) => t.id), ["t2"]);
  });
});
