import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeReport, buildInsights, fmtDuration, median } from "./report-analysis";

const H = 3600000, D = 86400000;
const now = new Date("2026-12-08T12:00:00-03:00");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const stages = [
  { id: "novo", name: "Novo", kind: "aberta" as const },
  { id: "prop", name: "Proposta", kind: "aberta" as const },
  { id: "won", name: "Ganho", kind: "ganho" as const },
  { id: "lost", name: "Perdido", kind: "perdido" as const },
];
const base = { stages, people: { u1: "Ana" }, wonTagSlugs: new Set(["ganho"]), now, from: new Date(now.getTime() - 30 * D), to: new Date(now.getTime() + D) };

describe("report-analysis", () => {
  it("formata durações", () => {
    assert.equal(fmtDuration(20 * 60000), "20 min");
    assert.equal(fmtDuration(2 * H + 15 * 60000), "2h 15min");
    assert.equal(fmtDuration(3 * D), "3 dias");
    assert.equal(fmtDuration(null), "—");
    assert.equal(median([5, 1, 3]), 3);
  });

  it("tempo na etapa, 1º atendimento, ganhos e parados", () => {
    const a = analyzeReport({
      ...base,
      leads: [
        // entrou há 10 dias, atendido em 30 min, foi para proposta há 9 dias e ganhou há 2 dias
        { id: "a", name: "Ana Lead", stage_id: "won", created_at: ago(10 * D), assignee_id: "u1", value: 1000, lead_classification: "hot" },
        // quente, parado em Proposta há 8 dias, sem atendimento
        { id: "b", name: "Bruno", stage_id: "prop", created_at: ago(8 * D + H), stage_entered_at: ago(8 * D), lead_classification: "hot" },
        // perdido saindo de Novo
        { id: "c", name: "Carla", stage_id: "lost", created_at: ago(5 * D) },
        // do Kommo: fica fora do 1º atendimento
        { id: "k", name: "Kommo", stage_id: "novo", created_at: ago(20 * D), kommo: "123" },
      ],
      events: [
        { lead_id: "a", kind: "note", actor_id: "u1", created_at: ago(10 * D - 30 * 60000) },
        { lead_id: "a", kind: "stage_changed", actor_id: "u1", created_at: ago(9 * D), mfrom: "novo", mto: "prop" },
        { lead_id: "a", kind: "stage_changed", actor_id: "u1", created_at: ago(2 * D), mfrom: "prop", mto: "won" },
        { lead_id: "b", kind: "stage_changed", actor_id: null, created_at: ago(8 * D), mfrom: "novo", mto: "prop" },
        { lead_id: "c", kind: "stage_changed", actor_id: "u1", created_at: ago(4 * D), mfrom: "novo", mto: "lost" },
      ],
    });
    const prop = a.stageRows.find((s) => s.id === "prop")!;
    assert.equal(prop.now, 1);
    assert.equal(Math.round(prop.stuckAvg! / D), 8);
    assert.equal(Math.round(prop.stayAvg! / D), 7); // a: 9d → 2d
    const novo = a.stageRows.find((s) => s.id === "novo")!;
    assert.equal(novo.passages, 3); // a (1d), b (1h), c (1d)
    assert.equal(a.response.considered, 3);
    assert.equal(a.response.answered, 2); // a (30 min), c (1 dia); b só teve automação
    assert.equal(a.response.waiting, 1);
    assert.equal(a.wonRows.length, 1);
    assert.equal(a.wonRows[0]!.journey, "Novo > Proposta > Ganho");
    assert.equal(Math.round(a.wonRows[0]!.daysToWin!), 8);
    assert.equal(a.hotOpen.length, 1);
    assert.equal(a.stuck.length, 2); // Bruno (8 dias) e o do Kommo (sem histórico: desde a entrada)
    assert.equal(a.lost[0]!.from, "Novo");
    const ana = a.people.find((p) => p.name === "Ana")!;
    assert.equal(ana.won, 1);
    const ins = buildInsights(a, { leads: 3, prevLeads: 2, conv: 1 / 3, prevConv: 0.5, bestSource: "Meta", allTime: false });
    assert.ok(ins.some((i) => i.text.includes("cresceu 50%")));
    assert.ok(ins.some((i) => i.tone === "bad" && i.text.includes("sem nenhum atendimento")));
  });
});
