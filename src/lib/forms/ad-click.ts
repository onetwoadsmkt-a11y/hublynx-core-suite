/**
 * Rastreamento de anúncios do Google no lead (formulários e webhook).
 *
 * O Google Ads com "marcação automática" acrescenta ao link de destino:
 * - gclid  → clique comum;
 * - gbraid / wbraid → cliques de iPhone/iOS e apps (vêm NO LUGAR do gclid);
 * - gad_source / gad_campaignid → presentes em quase todo clique de anúncio (o id da campanha).
 * Sem UTMs no link, o lead chegava "Sem rastreio". Aqui o Core completa o que dá para deduzir:
 * utm_source=google, utm_medium=cpc e utm_campaign = id da campanha, sem sobrescrever UTMs enviadas.
 */

export const AD_CLICK_KEYS = ["gbraid", "wbraid", "gad_source", "gad_campaignid"] as const;
export type AdClickKey = (typeof AD_CLICK_KEYS)[number];

type Attr = Partial<Record<string, string | null | undefined>>;

/** Lê os parâmetros extras do Google de uma URL (ex.: landing_url enviada pelo webhook). */
export function adClickFromUrl(url?: string | null): Partial<Record<AdClickKey | "gclid", string>> {
  if (!url) return {};
  try {
    const u = new URL(url);
    const out: Partial<Record<AdClickKey | "gclid", string>> = {};
    for (const k of [...AD_CLICK_KEYS, "gclid"] as const) {
      const v = u.searchParams.get(k)?.trim();
      if (v) out[k] = v.slice(0, 255);
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Completa a atribuição. Devolve os campos do lead (utm_source/medium/campaign, gclid) e
 * `google` (o que veio do Google, para guardar em metadata), sem apagar nada que já veio.
 */
export function fillAdAttribution(utm: Attr, landingUrl?: string | null) {
  const fromUrl = adClickFromUrl(landingUrl);
  const get = (k: string) => (utm[k] ?? undefined)?.toString().trim() || fromUrl[k as AdClickKey] || undefined;
  const gclid = get("gclid");
  const gbraid = get("gbraid");
  const wbraid = get("wbraid");
  const gadSource = get("gad_source");
  const gadCampaign = get("gad_campaignid");
  const isGoogleAd = !!(gclid || gbraid || wbraid || gadSource || gadCampaign);

  const out = {
    utm_source: get("utm_source"),
    utm_medium: get("utm_medium"),
    utm_campaign: get("utm_campaign"),
    // gbraid/wbraid são o "gclid" dos cliques de iPhone: entram no mesmo campo para o lead contar como Google Ads.
    gclid: gclid ?? gbraid ?? wbraid,
    google: null as null | { click_type: "gclid" | "gbraid" | "wbraid" | null; gbraid?: string; wbraid?: string; gad_source?: string; gad_campaignid?: string; inferred: string[] },
  };
  if (!isGoogleAd) return out;

  const inferred: string[] = [];
  if (!out.utm_source) { out.utm_source = "google"; inferred.push("utm_source"); }
  if (!out.utm_medium && out.utm_source.toLowerCase().includes("google")) { out.utm_medium = "cpc"; inferred.push("utm_medium"); }
  if (!out.utm_campaign && gadCampaign) { out.utm_campaign = gadCampaign; inferred.push("utm_campaign"); }
  out.google = {
    click_type: gclid ? "gclid" : gbraid ? "gbraid" : wbraid ? "wbraid" : null,
    ...(gbraid ? { gbraid } : {}),
    ...(wbraid ? { wbraid } : {}),
    ...(gadSource ? { gad_source: gadSource } : {}),
    ...(gadCampaign ? { gad_campaignid: gadCampaign } : {}),
    inferred,
  };
  return out;
}
