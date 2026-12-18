import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { leadNumber, stageMessageAllowed, hasDelivery, conditionsMatch, describeTrigger, renderTemplate, runKey, taskDueISO, triggerFires, type LeadFacts } from "./rules";

const lead: LeadFacts = {
  id: "l1", name: "Maria Souza", company: "Clínica Sorriso", email: "maria@x.com", phone: "",
  value: 5000, temperature: "quente", tags: ["Evento", "indicacao"], stage_id: "s1",
  stage_entered_at: "2026-10-10T12:00:00Z", openTasks: 0, overdueTasks: 0,
};

describe("automações — condições", () => {
  it("todas precisam bater", () => {
    assert.equal(conditionsMatch([{ field: "tags_any", value: ["evento"] }, { field: "temperature", value: ["quente"] }], lead), true);
    assert.equal(conditionsMatch([{ field: "tags_any", value: ["evento"] }, { field: "temperature", value: ["frio"] }], lead), false);
  });
  it("sem tag, valor, tarefas, e-mail e telefone", () => {
    assert.equal(conditionsMatch([{ field: "tags_none", value: ["perdido"] }], lead), true);
    assert.equal(conditionsMatch([{ field: "value_gte", value: 5000 }, { field: "value_lte", value: 9000 }], lead), true);
    assert.equal(conditionsMatch([{ field: "no_open_tasks" }], lead), true);
    assert.equal(conditionsMatch([{ field: "has_overdue_task" }], lead), false);
    assert.equal(conditionsMatch([{ field: "has_email" }], lead), true);
    assert.equal(conditionsMatch([{ field: "has_phone" }], lead), false);
  });
});

describe("automações — temperatura do card", () => {
  it("classificação do formulário vale antes da temperatura manual", () => {
    const frio = { ...lead, temperature: "morno", lead_classification: "Frio" };
    assert.equal(conditionsMatch([{ field: "temperature", value: ["frio"] }], frio), true);
    assert.equal(conditionsMatch([{ field: "temperature", value: ["morno"] }], frio), false);
    assert.equal(conditionsMatch([{ field: "temperature", value: ["frio"] }], { ...lead, lead_classification: "cold" }), true);
    assert.equal(conditionsMatch([{ field: "temperature", value: ["nutricao"] }], { ...lead, lead_classification: "Nutrição" }), true);
  });
  it("sem classificação, vale a temperatura manual", () => {
    assert.equal(conditionsMatch([{ field: "temperature", value: ["quente"] }], { ...lead, lead_classification: null }), true);
  });
});

describe("automações — gatilhos", () => {
  it("ao entrar e ao entrar com tag", () => {
    assert.equal(triggerFires({ type: "on_enter" }, { kind: "enter" }, lead), true);
    assert.equal(triggerFires({ type: "on_enter_with_tag", tag: "EVENTO" }, { kind: "enter" }, lead), true);
    assert.equal(triggerFires({ type: "on_enter_with_tag", tag: "vip" }, { kind: "enter" }, lead), false);
  });
  it("ao receber tag", () => {
    assert.equal(triggerFires({ type: "on_tag_added", tag: "vip" }, { kind: "tag_added", tag: "VIP" }, lead), true);
    assert.equal(triggerFires({ type: "on_tag_added", tag: "vip" }, { kind: "enter" }, lead), false);
  });
  it("10 dias após entrar na etapa", () => {
    const t = { type: "after_time" as const, minutes: 10 * 1440 };
    assert.equal(triggerFires(t, { kind: "tick", now: new Date("2026-10-19T12:00:00Z") }, lead), false);
    assert.equal(triggerFires(t, { kind: "tick", now: new Date("2026-10-20T12:00:00Z") }, lead), true);
    assert.equal(describeTrigger(t), "10 dia(s) após entrar na etapa");
  });
  it("uma execução por passagem na etapa (e por tag recebida)", () => {
    assert.equal(runKey({ type: "on_enter" }, lead, { kind: "enter" }), "2026-10-10T12:00:00Z");
    assert.equal(runKey({ type: "on_tag_added", tag: "vip" }, lead, { kind: "tag_added", tag: "VIP" }), "2026-10-10T12:00:00Z#tag:vip");
  });
});

describe("automações — modelo de e-mail e tarefa", () => {
  it("troca as variáveis e mantém as desconhecidas", () => {
    assert.equal(
      renderTemplate("Olá {primeiro_nome}, da {empresa} — etapa {etapa}. {xyz}", lead, { etapa: "Proposta" }),
      "Olá Maria, da Clínica Sorriso — etapa Proposta. {xyz}",
    );
  });
  it("tarefa daqui a N dias no horário de São Paulo", () => {
    // 22/10 20:00 em SP (23:00Z) → amanhã 10:00 SP = 23/10 13:00Z
    assert.equal(taskDueISO(1, "10:00", new Date("2026-10-22T23:00:00Z")), "2026-10-23T13:00:00.000Z");
  });
});

import { htmlToText, isHtmlBody, sanitizeEmailHtml } from "./rules";
describe("modelo de e-mail em HTML", () => {
  it("detecta HTML e mantém texto simples como texto", () => {
    assert.equal(isHtmlBody("<p>Olá {nome}</p>"), true);
    assert.equal(isHtmlBody("Olá {nome}, 2 < 3"), false);
  });
  it("escapa os dados do lead dentro do HTML", () => {
    const html = renderTemplate("<p>Olá {nome}</p>", { ...lead, name: "Ana <b>" }, {}, { html: true });
    assert.equal(html, "<p>Olá Ana &lt;b&gt;</p>");
  });
  it("remove scripts e eventos", () => {
    const out = sanitizeEmailHtml('<p onclick="x()">Oi</p><script>alert(1)</script><a href="javascript:x">l</a>');
    assert.equal(out.includes("script"), false);
    assert.equal(out.includes("onclick"), false);
    assert.equal(out.includes("javascript:"), false);
  });
  it("gera a versão em texto", () => {
    assert.equal(htmlToText('<h1>Oi</h1><p>Veja <a href="https://x.com">o site</a></p><ul><li>A</li></ul>'), "Oi\nVeja o site (https://x.com)\n• A");
  });
});

describe("WhatsApp individual no Kanban",()=>{
  const enter={kind:"enter"} as const;
  const trigger={type:"on_enter"} as const;
  it("aceita apenas entrada individual direta",()=>{
    assert.equal(stageMessageAllowed("individual",trigger,enter,0),true);
    assert.equal(stageMessageAllowed("individual",{type:"on_enter_with_tag",tag:"A"},enter,0),true);
    for(const src of ["batch","indirect"] as const) assert.equal(stageMessageAllowed(src,trigger,enter,0),false);
    assert.equal(stageMessageAllowed("individual",trigger,enter,1),false);
    assert.equal(stageMessageAllowed("individual",trigger,{kind:"tick",now:new Date()},0),false);
    assert.equal(stageMessageAllowed("individual",{type:"on_tag_added",tag:"A"},enter,0),false);
  });
  it("veda aplicação retroativa de mensagens",()=>{
    assert.ok(hasDelivery([{type:"send_whatsapp",text:"Olá"}]));
    assert.ok(hasDelivery([{type:"send_email",template_id:"abc"}]));
    assert.ok(!hasDelivery([{type:"add_note",text:"interno"}]));
  });
  it("normaliza um telefone sem aceitar listas, grupos ou extensões",()=>{
    assert.equal(leadNumber("(12) 99999-0000"),"5512999990000");
    assert.equal(leadNumber("+55 12 99999-0000"),"5512999990000");
    for(const s of [null,"","123","123@g.us","5512999990000,5512999990001","12 99999-0000 12 99999-0001"]) assert.equal(leadNumber(s),null);
  });
});