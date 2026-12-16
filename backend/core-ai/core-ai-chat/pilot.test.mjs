import assert from "node:assert/strict";
import { test } from "node:test";
import { asksForClosedMonth } from "./period-range.ts";
import { appendMemory, memoryTurns } from "./memory.ts";
import { pedeRadar, resumoRadar } from "../../../src/components/core-ai/radar.ts";

test("mês calendário fechado não é o período móvel nem comparação", () => {
  assert.ok(asksForClosedMonth("Quais leads entraram no último mês?"));
  assert.ok(asksForClosedMonth("Resumo do mês passado"));
  assert.equal(asksForClosedMonth("Últimos 30 dias"), false);
  assert.equal(asksForClosedMonth("Compare o último mês com este mês"), false);
});

test("retomada usa contexto anterior se a tela não enviar turnos", () => {
  const saved = [{ question: "Falta alguma confirmação?", answer: "Validar participação do sócio." }];
  assert.deepEqual(memoryTurns(saved, []), saved);
  const live = [{ question: "Há novidade hoje?", answer: "Ainda sem nota." }];
  assert.deepEqual(memoryTurns(saved, live), live);
});

test("memória guarda só turnos limitados e mascara contatos", () => {
  const repeats = Array.from({ length: 9 }, (_, i) => ({ question: `pergunta ${i}`, answer: "resposta" }));
  const recent = appendMemory(repeats, "mensagem para teste@exemplo.com", "Retorno na quinta");
  assert.equal(recent.length, 5);
  assert.equal(recent[0].question, "pergunta 5");
  assert.ok(!JSON.stringify(recent).includes("teste@exemplo.com"));
});

test("Radar reconhece apenas o atalho e não captura relatórios com filtros arbitrários", () => {
  assert.ok(pedeRadar("Mostre o Radar de Atendimento"));
  assert.ok(pedeRadar("Quem precisa de retorno hoje?"));
  assert.equal(pedeRadar("Quem precisa de retorno hoje no Meta?"), false);
});

test("Radar usa números fornecidos e deixa a falta de registro explícita", () => {
  const result = resumoRadar({ checked_at: "", local_date: "2026-12-16", vencidos: 2, hoje: 1, sem_contato: 3,
    total_abertos: 10, fontes: ["Funil"], funis: ["Novo Funil"], itens: [] });
  assert.match(result, /6 de 10/);
  assert.match(result, /"valor":2/);
  assert.match(result, /Ausência de registro não prova falta de atendimento/);
});
