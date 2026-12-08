import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MiniPdf, fitText, onColor, textWidth, winAnsi } from "./mini-pdf";

describe("mini-pdf", () => {
  it("acentos em WinAnsi e símbolos trocados", () => {
    assert.deepEqual(winAnsi("ção"), [0xe7, 0xe3, 0x6f]);
    assert.deepEqual(winAnsi("▲ 3"), [43, 32, 51]);
    assert.deepEqual(winAnsi("…"), [0x85]);
  });
  it("largura e corte com reticências", () => {
    assert.ok(Math.abs(textWidth("AAAA", 10) - 26.68) < 0.01);
    const cut = fitText("Reunião realizada com o cliente", 10, false, 60);
    assert.ok(cut.endsWith("…") && textWidth(cut, 10) <= 60);
  });
  it("texto legível sobre a cor da marca", () => {
    assert.equal(onColor("#F5C400"), "#0B1630");
    assert.equal(onColor("#0a2557"), "#FFFFFF");
  });
  it("gera um PDF com páginas e xref", () => {
    const pdf = new MiniPdf();
    pdf.text("Olá (teste)", 20, 30, { bold: true });
    pdf.addPage();
    pdf.rect(10, 10, 50, 20, { fill: "#00D084", r: 4 });
    const s = new TextDecoder("latin1").decode(pdf.toBytes({ title: "Relatório" }));
    assert.ok(s.startsWith("%PDF-1.4"));
    assert.ok(s.includes("/Count 2"));
    assert.ok(s.includes("(Ol\\341 \\(teste\\)) Tj"));
    assert.ok(s.trimEnd().endsWith("%%EOF"));
  });
});
