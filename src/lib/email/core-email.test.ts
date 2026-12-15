import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildEmailHtml, DEFAULT_FIELDS, EMAIL_KINDS, managementKeys, previewHtml } from "./core-email";

describe("modelos de e-mail do Core", () => {
  it("cada tipo leva ao callback com o tipo certo e a logo", () => {
    for (const k of EMAIL_KINDS) {
      const html = buildEmailHtml(k.kind, DEFAULT_FIELDS[k.kind]);
      assert.match(html, new RegExp(`token_hash=\\{\\{ \\.TokenHash \\}\\}&type=${k.otpType}`));
      assert.match(html, /core-suite-logo-branco\.png/);
    }
  });
  it("{{nome}} e {{empresa}} viram variáveis do Supabase e a prévia preenche", () => {
    const html = buildEmailHtml("confirmation", DEFAULT_FIELDS.confirmation);
    assert.match(html, /\{\{ if \.Data\.full_name \}\}, \{\{ \.Data\.full_name \}\}\{\{ end \}\}/);
    const p = previewHtml(html);
    assert.match(p, /Olá, Mariana! Seu Core está pronto\./);
    assert.match(p, /Empresa Exemplo/);
    assert.doesNotMatch(p, /\{\{/);
    assert.match(html, /Por onde começar/);
    assert.doesNotMatch(buildEmailHtml("magic_link", DEFAULT_FIELDS.magic_link), /Por onde começar/);
  });
  it("texto digitado não vira HTML", () => {
    const html = buildEmailHtml("magic_link", { ...DEFAULT_FIELDS.magic_link, title: "<script>x</script>" });
    assert.doesNotMatch(html, /<script>/);
  });
  it("chaves da API de gestão", () => {
    assert.deepEqual(managementKeys("magic_link"), { subject: "mailer_subjects_magic_link", content: "mailer_templates_magic_link_content" });
  });
});
