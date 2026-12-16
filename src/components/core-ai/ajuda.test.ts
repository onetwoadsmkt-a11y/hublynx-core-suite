import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HELP_CATEGORIES } from "@/lib/help/articles";
import { buscarAjuda, pedeAjuda } from "./ajuda";

describe("Core AI · Central de ajuda no chat", () => {
  it("reconhece dúvidas de uso", () => {
    assert.ok(pedeAjuda("Como faço para exportar os leads do pipeline?"));
    assert.ok(pedeAjuda("onde fica a central de ajuda"));
    assert.ok(pedeAjuda("passo a passo para criar um projeto"));
    assert.ok(pedeAjuda("como desfazer uma venda ganha?"));
    assert.ok(!pedeAjuda("como está o funil?"));
    assert.ok(!pedeAjuda("quais leads estão em reunião realizada?"));
    assert.ok(!pedeAjuda("como melhorar a conversão dos leads quentes"));
  });
  it("acha o guia certo", () => {
    const r1 = buscarAjuda(HELP_CATEGORIES, "Como faço para exportar os leads do pipeline?");
    assert.ok(r1.length > 0);
    assert.match(r1[0].artigo.title, /Exportar/i);
    const r2 = buscarAjuda(HELP_CATEGORIES, "como desfazer uma venda ganha?");
    assert.match(r2[0].artigo.title, /Desfazer/i);
    const r3 = buscarAjuda(HELP_CATEGORIES, "como exportar o dashboard em pdf");
    assert.match(r3[0].artigo.title, /Dashboard/i);
  });
});
