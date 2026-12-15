import { priceTableFrom, type PriceTable } from "./pricing";

/** Tabela de preços em vigor: pricing_config (chaves "core.*", a ativa mais recente) sobre o padrão. */
export async function loadPriceTable(db: { from: (t: string) => any }): Promise<PriceTable> {
  try {
    const { data, error } = await db
      .from("pricing_config")
      .select("key, value, active, valid_from")
      .like("key", "core.%")
      .eq("active", true)
      .order("valid_from", { ascending: false });
    if (error) return priceTableFrom({});
    const map: Record<string, number> = {};
    for (const r of (data ?? []) as any[]) if (map[r.key] === undefined) map[r.key] = Number(r.value);
    return priceTableFrom(map);
  } catch {
    return priceTableFrom({});
  }
}
