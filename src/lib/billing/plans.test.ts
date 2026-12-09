import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { billingBlocked, billingUpdateFor, periodEnd, todayBR, validDocument } from "./plans";

describe("billing plans", () => {
  it("valida CPF e CNPJ", () => {
    assert.equal(validDocument("529.982.247-25"), "52998224725");
    assert.equal(validDocument("111.111.111-11"), null);
    assert.equal(validDocument("11.222.333/0001-81"), "11222333000181");
    assert.equal(validDocument("11.222.333/0001-80"), null);
    assert.equal(validDocument("123"), null);
  });
  it("fim do período", () => {
    assert.equal(periodEnd("2026-01-31", "mensal"), "2026-02-28");
    assert.equal(periodEnd("2026-12-09", "mensal"), "2027-01-09");
    assert.equal(periodEnd("2026-12-09", "anual"), "2027-12-09");
  });
  it("data de hoje em Brasília", () => {
    assert.equal(todayBR(new Date("2026-12-10T01:30:00Z")), "2026-12-09");
  });
  it("bloqueio só depois da tolerância", () => {
    const base = { asaas_subscription_id: "sub_1", current_period_end: "2026-12-01" };
    assert.equal(billingBlocked({ ...base, billing_status: "atrasado" }, Date.parse("2026-12-05T12:00:00-03:00")), false);
    assert.equal(billingBlocked({ ...base, billing_status: "atrasado" }, Date.parse("2026-12-09T12:00:00-03:00")), true);
    assert.equal(billingBlocked({ ...base, billing_status: "ativo" }, Date.parse("2027-01-30T12:00:00-03:00")), false);
    assert.equal(billingBlocked({ ...base, asaas_subscription_id: null, billing_status: "atrasado" }, Date.parse("2027-01-30T12:00:00-03:00")), false);
  });
  it("eventos do Asaas", () => {
    assert.deepEqual(billingUpdateFor("PAYMENT_RECEIVED", { dueDate: "2026-12-09" }, "mensal"), { billing_status: "ativo", paid: true, current_period_end: "2027-01-09" });
    assert.equal(billingUpdateFor("PAYMENT_OVERDUE", null, "mensal")?.billing_status, "atrasado");
    assert.equal(billingUpdateFor("PAYMENT_REFUNDED", null, "mensal"), null);
  });
});
