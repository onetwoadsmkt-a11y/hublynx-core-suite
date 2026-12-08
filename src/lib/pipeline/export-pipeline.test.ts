import { describe, it as test } from "node:test";
import assert from "node:assert/strict";
import { leadChannel, monthKey, monthLabel, monthlySummary, toCsv, type ExportCtx } from "./export-pipeline";

const stages = [
  { id: "s1", name: "Novo", is_won: false, is_lost: false },
  { id: "won", name: "Venda ganha", is_won: true, is_lost: false },
  { id: "lost", name: "Perdido", is_won: false, is_lost: true },
] as any[];
const ctx: ExportCtx = { stageById: new Map(stages.map((s) => [s.id, s])), pipelineName: "P", wonTagSlugs: new Set(["ganho"]) };
const L = (o: Record<string, unknown>) => ({ id: Math.random().toString(), name: "x", tags: [], ...o }) as any;

describe("export-pipeline", () => {
  test("mês em português", () => {
    assert.equal(monthLabel(monthKey("2026-08-15T15:00:00-03:00")), "Agosto/2026");
    assert.equal(monthLabel(""), "Sem data");
  });

  test("canal", () => {
    assert.equal(leadChannel({ fbclid: "a", gclid: null, utm_source: null } as any), "Meta");
    assert.equal(leadChannel({ fbclid: null, gclid: null, utm_source: "Instagram" } as any), "Meta");
    assert.equal(leadChannel({ fbclid: null, gclid: "g", utm_source: null } as any), "Google");
    assert.equal(leadChannel({ fbclid: null, gclid: null, utm_source: "newsletter" } as any), "Outra UTM");
    assert.equal(leadChannel({ fbclid: null, gclid: null, utm_source: null } as any), "Sem rastreio");
  });

  test("resumo por mês com total", () => {
    const rows = monthlySummary([
      L({ created_at: "2026-09-02T12:00:00-03:00", stage_id: "won", value: 1000, fbclid: "f" }),
      L({ created_at: "2026-08-10T12:00:00-03:00", stage_id: "s1", lead_classification: "hot" }),
      L({ created_at: "2026-08-11T12:00:00-03:00", stage_id: "lost" }),
      L({ created_at: "2026-08-12T12:00:00-03:00", stage_id: "s1", tags: ["GANHO"], value: 500 }),
    ], ctx);
    assert.deepEqual(rows.map((r) => r.label), ["Agosto/2026", "Setembro/2026", "TOTAL"]);
    assert.deepEqual([rows[0]!.leads, rows[0]!.ganhos, rows[0]!.perdidos, rows[0]!.emAberto, rows[0]!.quentes, rows[0]!.valorGanho], [3, 1, 1, 1, 1, 500]);
    assert.deepEqual([rows[2]!.leads, rows[2]!.ganhos, rows[2]!.valorGanho, rows[2]!.meta, rows[2]!.semRastreio], [4, 2, 1500, 1, 3]);
  });

  test("csv com ; e aspas", () => {
    const csv = toCsv([{ Nome: 'Ana; "A"', Valor: 10 }]);
    assert.ok(csv.startsWith("\uFEFFNome;Valor"));
    assert.ok(csv.includes('"Ana; ""A""";10'));
  });
});
