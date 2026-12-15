import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aiLevel, aiPercent, aiRemaining, monthStartBR } from "./core-ai-plan";

describe("plano Core AI", () => {
  it("mês começa no horário de Brasília", () => {
    assert.equal(monthStartBR(new Date("2026-12-01T02:00:00Z")), "2026-11-01T00:00:00-03:00");
    assert.equal(monthStartBR(new Date("2026-12-01T03:00:00Z")), "2026-12-01T00:00:00-03:00");
  });
  it("níveis e saldo da franquia", () => {
    assert.equal(aiLevel({ quota: 100, used: 10, active: true }), "ok");
    assert.equal(aiLevel({ quota: 100, used: 80, active: true }), "alerta");
    assert.equal(aiLevel({ quota: 100, used: 100, active: true }), "esgotado");
    assert.equal(aiLevel({ quota: 100, used: 0, active: false }), "inativo");
    assert.equal(aiRemaining({ quota: 100, used: 130, active: true }), 0);
    assert.equal(aiPercent({ quota: 300, used: 150, active: true }), 50);
    assert.equal(aiPercent({ quota: 0, used: 0, active: true }), 0);
  });
});
