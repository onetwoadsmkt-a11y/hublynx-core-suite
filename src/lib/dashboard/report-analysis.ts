import { leadTemperature } from "@/lib/pipeline/board-filters";
import { isWonLead } from "@/lib/pipeline/lead-status";

/**
 * Análise do relatório completo do Dashboard (puro, testado): tempo nas etapas,
 * tempo até o 1º atendimento, listas de leads (ganhos, quentes, parados, perdidos),
 * desempenho por responsável e frases de análise.
 */

export type ReportLead = {
  id: string;
  name: string;
  company?: string | null;
  stage_id: string | null;
  value?: number | null;
  source?: string | null;
  utm_source?: string | null;
  utm_campaign?: string | null;
  created_at: string;
  tags?: string[] | null;
  lead_classification?: string | null;
  temperature?: string | null;
  assignee_id?: string | null;
  owner_id?: string | null;
  converted_at?: string | null;
  converted_client_id?: string | null;
  last_contact_at?: string | null;
  stage_entered_at?: string | null;
  /** metadata->>kommo_id: lead trazido do Kommo (histórico anterior não existe aqui). */
  kommo?: string | null;
};

export type ReportEvent = {
  lead_id: string;
  kind: string;
  actor_id: string | null;
  created_at: string;
  mfrom?: string | null;
  mto?: string | null;
};

export type StageKind = "aberta" | "ganho" | "perdido" | "nutricao";
export type ReportStage = { id: string; name: string; color?: string | null; pipeline?: string | null; kind: StageKind };

export type AnalysisInput = {
  stages: ReportStage[];
  leads: ReportLead[];
  events: ReportEvent[];
  people: Record<string, string>;
  wonTagSlugs: Set<string>;
  /** Período do relatório (fim exclusivo). Sem período = tudo. */
  from?: Date | null;
  to?: Date | null;
  now?: Date;
};

const DAY = 86400000;
const HOUR = 3600000;

/** Ações de uma pessoa da equipe que contam como atendimento (automações gravam sem actor_id). */
export const HUMAN_KINDS = new Set([
  "stage_changed", "note", "note_added", "task_created", "task_done", "task_note", "task_result",
  "next_action", "follow_up", "email_sent", "status_changed", "tag_added", "tag_removed", "converted",
]);

const t = (iso?: string | null) => (iso ? new Date(iso).getTime() : NaN);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** "35 min", "4 h", "2,5 dias". */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null || !isFinite(ms)) return "—";
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60000))} min`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const m = Math.round((ms - h * HOUR) / 60000);
    return m >= 5 && h < 10 ? `${h}h ${String(m).padStart(2, "0")}min` : `${Math.round(ms / HOUR)} h`;
  }
  const d = ms / DAY;
  return `${d < 10 ? d.toFixed(1).replace(".", ",").replace(",0", "") : Math.round(d)} dia${d >= 1.95 ? "s" : ""}`;
}

export const fmtDay = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
};

const TEMP_LABEL: Record<string, string> = { quente: "Quente", morno: "Morno", frio: "Frio", nutricao: "Nutrição" };

export function analyzeReport(input: AnalysisInput) {
  const now = (input.now ?? new Date()).getTime();
  const from = input.from?.getTime() ?? -Infinity;
  const to = input.to?.getTime() ?? Infinity;
  const inPeriod = (ms: number) => ms >= from && ms < to;
  const stageById = new Map(input.stages.map((s) => [s.id, s]));
  const wonStages = new Set(input.stages.filter((s) => s.kind === "ganho").map((s) => s.id));
  const kindOf = (id: string | null | undefined): StageKind | null => (id ? stageById.get(id)?.kind ?? null : null);
  const stageName = (id: string | null | undefined) => (id ? stageById.get(id)?.name ?? "Outra etapa" : "Sem etapa");
  const person = (l: ReportLead) => {
    const id = l.assignee_id || l.owner_id;
    return id ? input.people[id] ?? "Sem nome" : "Sem responsável";
  };

  const evByLead = new Map<string, ReportEvent[]>();
  for (const e of input.events) (evByLead.get(e.lead_id) ?? evByLead.set(e.lead_id, []).get(e.lead_id)!).push(e);
  for (const list of evByLead.values()) list.sort((a, b) => t(a.created_at) - t(b.created_at));

  /* ---------- Tempo nas etapas ---------- */
  type Acc = { stays: number[]; stuck: number[] };
  const acc = new Map<string, Acc>();
  const A = (id: string) => acc.get(id) ?? acc.set(id, { stays: [], stuck: [] }).get(id)!;
  const enteredAt = new Map<string, number>();
  const journeys = new Map<string, string[]>();

  for (const l of input.leads) {
    const evs = (evByLead.get(l.id) ?? []).filter((e) => e.kind === "stage_changed" && (e.mto || e.mfrom));
    const path: string[] = [];
    let curStage: string | null = evs[0]?.mfrom ?? l.stage_id;
    let curT = t(l.created_at);
    let first = true;
    if (curStage) path.push(curStage);
    for (const e of evs) {
      const end = t(e.created_at);
      const st = e.mfrom ?? curStage;
      // 1ª passagem de lead do Kommo começa na data de lá (antes do Core): não conta.
      if (st && !(first && l.kommo) && end >= curT && inPeriod(end)) A(st).stays.push(end - curT);
      first = false;
      curStage = e.mto ?? null;
      curT = end;
      if (curStage && path[path.length - 1] !== curStage) path.push(curStage);
    }
    journeys.set(l.id, path);
    if (l.stage_id) {
      const ent = t(l.stage_entered_at) || (curStage === l.stage_id ? curT : NaN);
      const since = isFinite(ent) ? ent : curT;
      enteredAt.set(l.id, since);
      if (kindOf(l.stage_id) === "aberta") A(l.stage_id).stuck.push(Math.max(0, now - since));
    }
  }

  const stageRows = input.stages.map((s) => {
    const a = acc.get(s.id) ?? { stays: [], stuck: [] };
    const nowCount = input.leads.filter((l) => l.stage_id === s.id).length;
    return {
      id: s.id,
      name: s.name,
      pipeline: s.pipeline ?? null,
      color: s.color ?? null,
      kind: s.kind,
      now: nowCount,
      stuckAvg: s.kind === "aberta" ? avg(a.stuck) : null,
      stuckMax: s.kind === "aberta" && a.stuck.length ? Math.max(...a.stuck) : null,
      stuck7: a.stuck.filter((x) => x >= 7 * DAY).length,
      stayAvg: avg(a.stays),
      stayMedian: median(a.stays),
      passages: a.stays.length,
    };
  });

  /* ---------- 1º atendimento ---------- */
  const periodLeads = input.leads.filter((l) => inPeriod(t(l.created_at)));
  const responseOf = new Map<string, number | null>();
  for (const l of periodLeads) {
    if (l.kommo) continue;
    const c = t(l.created_at);
    const ev = (evByLead.get(l.id) ?? []).find((e) => e.actor_id && HUMAN_KINDS.has(e.kind) && t(e.created_at) >= c - 60000);
    responseOf.set(l.id, ev ? Math.max(0, t(ev.created_at) - c) : null);
  }
  const answered = [...responseOf.values()].filter((v): v is number => v != null);
  const waiting = periodLeads.filter((l) => responseOf.has(l.id) && responseOf.get(l.id) == null);
  const buckets = [
    { label: "Até 15 min", max: 15 * 60000 },
    { label: "15 a 60 min", max: HOUR },
    { label: "1 a 4 h", max: 4 * HOUR },
    { label: "4 a 24 h", max: DAY },
    { label: "Mais de 24 h", max: Infinity },
  ];
  const dist = buckets.map((b, i) => ({
    label: b.label,
    n: answered.filter((v) => v <= b.max && (i === 0 || v > buckets[i - 1]!.max)).length,
  }));
  dist.push({ label: "Sem atendimento", n: waiting.length });
  const response = {
    considered: responseOf.size,
    answered: answered.length,
    avg: avg(answered),
    median: median(answered),
    within1h: answered.length ? answered.filter((v) => v <= HOUR).length / responseOf.size : null,
    dist,
    waiting: waiting.length,
    oldestWaiting: waiting.length ? Math.max(...waiting.map((l) => now - t(l.created_at))) : null,
  };

  /* ---------- Listas ---------- */
  const isWon = (l: ReportLead) => isWonLead(l, wonStages, input.wonTagSlugs);
  const lastActivity = (l: ReportLead) => {
    const evs = evByLead.get(l.id) ?? [];
    const last = evs.length ? t(evs[evs.length - 1]!.created_at) : NaN;
    const lc = t(l.last_contact_at);
    const best = Math.max(isFinite(last) ? last : -Infinity, isFinite(lc) ? lc : -Infinity);
    return isFinite(best) ? best : null;
  };
  const tempOf = (l: ReportLead) => leadTemperature(l);
  const journeyText = (l: ReportLead) => {
    const names = (journeys.get(l.id) ?? []).map(stageName);
    return names.length > 5 ? [...names.slice(0, 2), "…", ...names.slice(-2)].join(" > ") : names.join(" > ");
  };

  const wonRows = input.leads
    .filter(isWon)
    .map((l) => {
      const ev = (evByLead.get(l.id) ?? []).find((e) => e.kind === "stage_changed" && e.mto && wonStages.has(e.mto));
      const wonAt = ev ? t(ev.created_at) : t(l.converted_at);
      return { l, wonAt: isFinite(wonAt) ? wonAt : null };
    })
    .filter(({ l, wonAt }) => (wonAt != null ? inPeriod(wonAt) : inPeriod(t(l.created_at))))
    .sort((a, b) => (b.wonAt ?? 0) - (a.wonAt ?? 0))
    .map(({ l, wonAt }) => ({
      name: l.name,
      company: l.company ?? "",
      value: Number(l.value ?? 0),
      source: l.source || l.utm_source || "Sem origem",
      temp: TEMP_LABEL[tempOf(l) ?? ""] ?? "—",
      created: fmtDay(l.created_at),
      wonAt: wonAt ? fmtDay(new Date(wonAt).toISOString()) : "—",
      daysToWin: wonAt ? (wonAt - t(l.created_at)) / DAY : null,
      person: person(l),
      journey: journeyText(l),
    }));

  const openLeads = input.leads.filter((l) => kindOf(l.stage_id) === "aberta" && !isWon(l));
  const openRow = (l: ReportLead) => {
    const since = enteredAt.get(l.id);
    const la = lastActivity(l);
    return {
      name: l.name,
      company: l.company ?? "",
      stage: stageName(l.stage_id),
      inStage: since != null ? now - since : null,
      lastActivity: la != null ? now - la : null,
      value: Number(l.value ?? 0),
      source: l.source || l.utm_source || "Sem origem",
      temp: TEMP_LABEL[tempOf(l) ?? ""] ?? "—",
      person: person(l),
    };
  };
  const hotOpen = openLeads.filter((l) => tempOf(l) === "quente").map(openRow).sort((a, b) => (b.inStage ?? 0) - (a.inStage ?? 0));
  const stuck = openLeads.map(openRow).filter((r) => (r.inStage ?? 0) >= 7 * DAY).sort((a, b) => (b.inStage ?? 0) - (a.inStage ?? 0));

  const lost: { name: string; from: string; source: string; temp: string; days: number; at: string; person: string }[] = [];
  const lostFrom = new Map<string, number>();
  for (const l of input.leads) {
    if (kindOf(l.stage_id) !== "perdido") continue;
    const ev = [...(evByLead.get(l.id) ?? [])].reverse().find((e) => e.kind === "stage_changed" && e.mto === l.stage_id);
    const at = ev ? t(ev.created_at) : t(l.stage_entered_at) || t(l.created_at);
    if (!inPeriod(at)) continue;
    const fromName = ev?.mfrom ? stageName(ev.mfrom) : "—";
    lostFrom.set(fromName, (lostFrom.get(fromName) ?? 0) + 1);
    lost.push({
      name: l.name,
      from: fromName,
      source: l.source || l.utm_source || "Sem origem",
      temp: TEMP_LABEL[tempOf(l) ?? ""] ?? "—",
      days: (at - t(l.created_at)) / DAY,
      at: fmtDay(new Date(at).toISOString()),
      person: person(l),
    });
  }
  lost.sort((a, b) => (a.at < b.at ? 1 : -1));
  const lostByStage = [...lostFrom.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);

  /* ---------- Por responsável ---------- */
  const byPerson = new Map<string, { name: string; leads: number; won: number; wonValue: number; resp: number[]; hotOpen: number; stuck: number }>();
  const P = (name: string) => byPerson.get(name) ?? byPerson.set(name, { name, leads: 0, won: 0, wonValue: 0, resp: [], hotOpen: 0, stuck: 0 }).get(name)!;
  for (const l of periodLeads) {
    const p = P(person(l));
    p.leads++;
    if (isWon(l)) { p.won++; p.wonValue += Number(l.value ?? 0); }
    const r = responseOf.get(l.id);
    if (r != null) p.resp.push(r);
  }
  for (const r of hotOpen) P(r.person).hotOpen++;
  for (const r of stuck) P(r.person).stuck++;
  const people = [...byPerson.values()]
    .map((p) => ({ ...p, conv: p.leads ? p.won / p.leads : 0, respAvg: avg(p.resp) }))
    .sort((a, b) => b.leads - a.leads || b.won - a.won);

  /* ---------- Classificação × resultado (leads do período) ---------- */
  const temps = (["quente", "morno", "frio", "nutricao"] as const).map((k) => {
    const ls = periodLeads.filter((l) => tempOf(l) === k);
    const won = ls.filter(isWon);
    return { key: k, label: TEMP_LABEL[k]!, n: ls.length, won: won.length, wonValue: won.reduce((a, l) => a + Number(l.value ?? 0), 0) };
  });

  const winDays = wonRows.map((w) => w.daysToWin).filter((d): d is number => d != null);
  return {
    stageRows,
    response,
    wonRows,
    wonAvgDays: avg(winDays),
    hotOpen,
    stuck,
    lost,
    lostByStage,
    people,
    temps,
    openCount: openLeads.length,
  };
}

export type ReportAnalysis = ReturnType<typeof analyzeReport>;

/** Frases da análise (o que está bom, o que precisa de atenção). */
export function buildInsights(a: ReportAnalysis, m: {
  leads: number; prevLeads: number | null; conv: number; prevConv: number | null; bestSource?: string | null; allTime: boolean;
}): { tone: "good" | "warn" | "bad" | "info"; text: string }[] {
  const out: { tone: "good" | "warn" | "bad" | "info"; text: string }[] = [];
  const pct = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")}%`;

  if (!m.allTime && m.prevLeads != null) {
    if (m.prevLeads === 0) out.push({ tone: "info", text: `Entraram ${m.leads} leads no período (sem base de comparação no período anterior).` });
    else {
      const g = (m.leads - m.prevLeads) / m.prevLeads;
      out.push({ tone: g >= 0 ? "good" : "bad", text: `Entrada de leads ${g >= 0 ? "cresceu" : "caiu"} ${Math.abs(Math.round(g * 100))}% (${m.leads} contra ${m.prevLeads} no período anterior).` });
    }
  }
  if (m.prevConv != null && !m.allTime) {
    const d = (m.conv - m.prevConv) * 100;
    out.push({ tone: d >= 0 ? "good" : "warn", text: `Conversão de ${pct(m.conv)} — ${d >= 0 ? "+" : ""}${d.toFixed(1).replace(".", ",")} p.p. em relação ao período anterior.` });
  } else out.push({ tone: "info", text: `Conversão do período: ${pct(m.conv)}.` });
  if (m.bestSource) out.push({ tone: "good", text: `Melhor canal em conversão: ${m.bestSource}.` });

  const r = a.response;
  if (r.avg != null) {
    const ok = (r.median ?? r.avg) <= HOUR;
    out.push({ tone: ok ? "good" : "warn", text: `Tempo até o 1º atendimento: média ${fmtDuration(r.avg)}, mediana ${fmtDuration(r.median)}; ${r.within1h != null ? pct(r.within1h) : "—"} atendidos em até 1 hora.` });
  }
  if (r.waiting > 0) out.push({ tone: "bad", text: `${r.waiting} lead${r.waiting > 1 ? "s" : ""} do período ainda sem nenhum atendimento (o mais antigo há ${fmtDuration(r.oldestWaiting)}).` });

  const gargalo = a.stageRows
    .filter((s) => s.kind === "aberta" && s.now >= 3 && s.stuckAvg != null)
    .sort((x, y) => (y.stuckAvg ?? 0) - (x.stuckAvg ?? 0))[0];
  if (gargalo) out.push({ tone: (gargalo.stuckAvg ?? 0) > 7 * DAY ? "bad" : "warn", text: `Maior tempo parado: "${gargalo.name}"${gargalo.pipeline ? ` (${gargalo.pipeline})` : ""}, com ${gargalo.now} leads há ${fmtDuration(gargalo.stuckAvg)} em média.` });
  if (a.stuck.length) out.push({ tone: "warn", text: `${a.stuck.length} lead${a.stuck.length > 1 ? "s" : ""} em aberto parado${a.stuck.length > 1 ? "s" : ""} há 7 dias ou mais na mesma etapa.` });

  const hotIdle = a.hotOpen.filter((h) => (h.lastActivity ?? Infinity) > 3 * DAY).length;
  if (a.hotOpen.length) out.push({ tone: hotIdle ? "bad" : "good", text: hotIdle
    ? `${a.hotOpen.length} leads quentes em aberto; ${hotIdle} sem nenhuma atividade há mais de 3 dias.`
    : `${a.hotOpen.length} leads quentes em aberto, todos com atividade nos últimos 3 dias.` });

  const hot = a.temps.find((x) => x.key === "quente")!, cold = a.temps.find((x) => x.key === "frio")!;
  if (hot.n && cold.n) {
    const h = hot.won / hot.n, c = cold.won / cold.n;
    const ratio = c > 0 ? h / c : null;
    out.push({
      tone: h >= c ? "info" : "warn",
      text: ratio != null && ratio >= 1.5
        ? `Quentes convertem ${pct(h)} e frios ${pct(c)} (${Math.round(ratio)}× mais): vale priorizar os quentes.`
        : h < c
          ? `Atenção: frios convertem mais (${pct(c)}) que quentes (${pct(h)}) — revise os critérios do lead scoring.`
          : `Quentes convertem ${pct(h)} e frios ${pct(c)}.`,
    });
  }
  if (a.wonAvgDays != null) out.push({ tone: "info", text: `Uma venda leva em média ${fmtDuration(a.wonAvgDays * DAY)} da entrada do lead até o ganho.` });
  if (a.lostByStage[0] && a.lost.length) out.push({ tone: "warn", text: `${a.lost.length} perdidos no período; a maioria saiu de "${a.lostByStage[0].name}" (${a.lostByStage[0].n}).` });

  const ranked = a.people.filter((p) => p.name !== "Sem responsável" && p.leads >= 5).sort((x, y) => y.conv - x.conv);
  if (ranked.length >= 2) out.push({ tone: "info", text: `Melhor conversão da equipe: ${ranked[0]!.name} (${pct(ranked[0]!.conv)} em ${ranked[0]!.leads} leads).` });
  const orphan = a.people.find((p) => p.name === "Sem responsável");
  if (orphan && orphan.leads) out.push({ tone: "warn", text: `${orphan.leads} leads do período sem responsável definido.` });
  return out;
}
