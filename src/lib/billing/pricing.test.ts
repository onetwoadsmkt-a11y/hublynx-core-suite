import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { billingNotice, computeBill, memberKind } from "./pricing";

const T = "2026-12-15";
const total = (x: ReturnType<typeof computeBill>) => x.total;

describe("mensalidade pela tabela", () => {
  it("tipo de usuário", () => {
    assert.equal(memberKind({ role: "org_admin", modules: [] }), "completo");
    assert.equal(memberKind({ role: "user", modules: ["crm", "projects"] }), "completo");
    assert.equal(memberKind({ role: "user", modules: ["projects"] }), "projeto");
    assert.equal(memberKind({ role: "guest", modules: ["projects"] }), "portal");
  });
  it("exemplo aprovado: 3 completos + 6 de projeto = R$ 259,30", () => {
    assert.equal(total(computeBill({ full: 3, project: 6, portal: 12, ai: null, today: T })), 259.3);
  });
  it("completo adicional e teto de 10 usuários cobrados", () => {
    assert.equal(total(computeBill({ full: 5, project: 0, portal: 0, ai: null, today: T })), 249.7);
    const big = computeBill({ full: 4, project: 20, portal: 0, ai: null, today: T });
    // 3 incluídos + 1 completo (39,90) + 6 de projeto (89,40) = 10 cobrados
    assert.equal(big.total, 299.2);
    assert.equal(big.counted, 10);
    assert.equal(big.capped, 14);
  });
  it("contrato Valesafe: R$ 169,90 com até 10 usuários e Core AI 300 grátis até 28/02/2027", () => {
    const terms = { fixedPrice: 169.9, includedUsers: 10, userCap: 10 };
    const ai = { quota: 300, price: 0, active: true, freeUntil: "2027-02-28" };
    assert.equal(total(computeBill({ full: 4, project: 5, portal: 3, terms, ai, today: T })), 169.9);
    assert.equal(total(computeBill({ full: 4, project: 9, portal: 3, terms, ai, today: T })), 169.9);
    assert.equal(total(computeBill({ full: 4, project: 5, portal: 3, terms, ai, today: "2027-03-01" })), 229.8);
  });
  it("Core AI: 50 incluído, 1.000 por R$ 149,90", () => {
    assert.equal(total(computeBill({ full: 1, project: 0, portal: 0, ai: { quota: 50, price: 0, active: true, freeUntil: null }, today: T })), 169.9);
    assert.equal(total(computeBill({ full: 1, project: 0, portal: 0, ai: { quota: 1000, price: 0, active: true, freeUntil: null }, today: T })), 319.8);
  });
});

describe("aviso de cobrança", () => {
  const b = { viaAsaas: true, status: "ativo", periodEnd: "2026-12-18", lastDue: null, graceDays: 7 };
  it("antes, no dia e atrasada", () => {
    assert.equal(billingNotice(b, T, true)?.tone, "info");
    assert.equal(billingNotice({ ...b, periodEnd: T }, T, true)?.tone, "warn");
    assert.equal(billingNotice({ ...b, periodEnd: "2027-01-30" }, T, true), null);
    const late = billingNotice({ ...b, status: "atrasado", lastDue: "2026-12-12" }, T, true);
    assert.equal(late?.tone, "danger");
    assert.match(late?.text ?? "", /4 dias/);
  });
  it("quem não é admin só vê atraso; contrato direto não tem aviso", () => {
    assert.equal(billingNotice(b, T, false), null);
    assert.equal(billingNotice({ ...b, status: "atrasado", lastDue: "2026-12-12" }, T, false)?.tone, "danger");
    assert.equal(billingNotice({ ...b, viaAsaas: false, status: "atrasado" }, T, true), null);
  });
});

describe("tabela configurável", () => {
  it("valores gravados substituem o padrão e entram no cálculo", async () => {
    const { priceTableFrom, PRICE_KEYS } = await import("./pricing");
    const p = priceTableFrom({ [PRICE_KEYS.projectUser]: 9.9, [PRICE_KEYS.ai1Price]: 49.9 });
    assert.equal(p.core, 169.9);
    assert.equal(p.projectUser, 9.9);
    assert.equal(computeBill({ full: 3, project: 2, portal: 0, ai: { quota: 300, price: 0, active: true, freeUntil: null }, today: T, prices: p }).total, 239.6);
  });
});
