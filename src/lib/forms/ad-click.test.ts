import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fillAdAttribution } from "./ad-click";

describe("ad-click", () => {
  it("clique de iPhone (gbraid) sem UTMs vira Google Ads com a campanha", () => {
    const r = fillAdAttribution({}, "https://form.hublynx.com.br/f/x?gad_source=1&gad_campaignid=22334455&gbraid=0AAAAA9xyz");
    assert.equal(r.utm_source, "google");
    assert.equal(r.utm_medium, "cpc");
    assert.equal(r.utm_campaign, "22334455");
    assert.equal(r.gclid, "0AAAAA9xyz");
    assert.equal(r.google?.click_type, "gbraid");
  });
  it("não sobrescreve UTMs enviadas", () => {
    const r = fillAdAttribution({ utm_source: "google", utm_medium: "pesquisa", utm_campaign: "franquias-sp", gclid: "abc" });
    assert.equal(r.utm_medium, "pesquisa");
    assert.equal(r.utm_campaign, "franquias-sp");
    assert.deepEqual(r.google?.inferred, []);
  });
  it("sem nada do Google, não inventa origem", () => {
    const r = fillAdAttribution({ fbclid: "x" } as never, "https://site.com/?utm_source=instagram");
    assert.equal(r.utm_source, undefined);
    assert.equal(r.google, null);
  });
});
