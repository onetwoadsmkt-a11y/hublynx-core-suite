import { MiniPdf, fitText, mix, onColor, textWidth } from "@/lib/pdf/mini-pdf";

/**
 * Relatório em PDF do Dashboard comercial (botão "Exportar PDF"): mesmos blocos da
 * tela — indicadores, evolução, funil, kanban agora, tags, classificação e origem —
 * nas cores da empresa (destaque = cor da marca; faixa escura = cor escura da logo).
 */

export type Delta = { text: string; tone: "up" | "down" | "flat" } | null;

export type DashPdfModel = {
  orgName: string;
  periodText: string;
  pipelineText: string;
  generatedAt: string;
  kpis: { label: string; value: string; extra?: string; delta: Delta; hint: string; spark: number[] }[];
  negotiation: { value: string; leads: number };
  evolution: { subtitle: string; weeks: { label: string; leads: number; ganhos: number }[] };
  funnel: { label: string; value: number }[];
  conversion: string;
  report?: DashPdfReport | null;
  kanban: {
    subtitle: string;
    groups: {
      name: string | null;
      subtitle?: string;
      stages: { name: string; color: string; count: number; amount: string; foot: string; kind: "ganho" | "perdido" | "nutricao" | "aberta" }[];
    }[];
  };
  tags: { subtitle: string; rows: { name: string; color: string; count: number; pct: number }[]; empty?: string };
  classes: { subtitle: string; rows: { label: string; color: string; n: number; won: number }[]; note?: string };
  sources: { rows: { name: string; n: number; conv: string; best: boolean }[] };
};

/** Relatório completo (opcional): análise, funil por objetivo, tempos e listas de leads. */
export type DashPdfReport = {
  insights: { tone: "good" | "warn" | "bad" | "info"; text: string }[];
  goal?: {
    title: string;
    steps: { label: string; count: number; pct: number; pass: number | null; target: number | null; below: boolean }[];
    exits: { label: string; count: number }[];
    objective: string;
    worst?: string;
  } | null;
  stageTimes: { name: string; pipeline: string | null; color: string; kind: string; now: number; stuckAvg: string; stuckMax: string; stuck7: number; stayAvg: string; stayMedian: string; passages: number; stuckDays: number }[];
  response: { avg: string; median: string; within1h: string; considered: number; answered: number; waiting: number; oldest: string; dist: { label: string; n: number }[] };
  people: { name: string; leads: number; won: number; conv: string; wonValue: string; resp: string; hotOpen: number; stuck: number }[];
  temps: { label: string; color: string; n: number; won: number; conv: string; wonValue: string }[];
  won: { rows: string[][]; total: number; avgDays: string; value: string };
  hot: { rows: string[][]; total: number; idle: boolean[] };
  stuck: { rows: string[][]; total: number };
  lost: { rows: string[][]; total: number; byStage: string };
};

export type DashPdfBrand = { primary: string; ink: string; logo?: { bytes: Uint8Array; w: number; h: number } | null };

const INK = "#0B1630";
const MUTED = "#64748B";
const BORDER = "#E2E8F0";
const SOFT = "#F1F5F4";
const UP = "#047857";
const DOWN = "#E11D48";

const M = 28; // margem
const GAP = 10;

/** Cor em #rrggbb (aceita #rgb); qualquer outra coisa vira a cor de reserva. */
export function safeHex(c: string | null | undefined, fallback: string): string {
  const v = (c ?? "").trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) return "#" + [...v.slice(1)].map((ch) => ch + ch).join("");
  return fallback;
}

export function buildDashboardPdf(model: DashPdfModel, brand: DashPdfBrand): Uint8Array {
  const pdf = new MiniPdf();
  const W = pdf.width - M * 2;
  const P = brand.primary;
  const D = brand.ink;
  const onD = onColor(D);
  const subOnD = mix(onD, D, 0.32);
  // Cor de destaque legível sobre branco (marcas muito claras, ex. amarelo, escurecem um pouco).
  const accentText = onColor(P) === INK ? mix(P, INK, 0.45) : P;
  let y = M;

  const panel = (x: number, yy: number, w: number, h: number) => pdf.rect(x, yy, w, h, { fill: "#FFFFFF", stroke: BORDER, r: 10, lineWidth: 0.8 });
  const title = (s: string, x: number, yy: number, sub?: string, w = 300) => {
    pdf.text(s, x, yy + 12, { size: 11.5, bold: true, color: INK });
    if (sub) pdf.text(sub, x, yy + 26, { size: 8.5, color: MUTED, maxWidth: w });
  };
  const ensure = (h: number) => {
    if (y + h > pdf.height - M - 14) { pdf.addPage(); y = M; pageHeader(); }
  };

  // Cabeçalho completo (página 1): faixa na cor escura da marca com logo, empresa e período.
  const header = () => {
    const h = 66;
    pdf.rect(M, y, W, h, { fill: D, r: 12 });
    let tx = M + 18;
    if (brand.logo) {
      const lh = 38, lw = Math.min(110, (brand.logo.w / brand.logo.h) * lh);
      pdf.rect(M + 14, y + 14, lw + 12, lh, { fill: "#FFFFFF", r: 8 });
      pdf.jpeg(brand.logo.bytes, brand.logo.w, brand.logo.h, M + 20, y + 14 + (lh - (lw / (brand.logo.w / brand.logo.h))) / 2, lw, lw / (brand.logo.w / brand.logo.h));
      tx = M + 14 + lw + 26;
    }
    pdf.text(model.orgName.toUpperCase(), tx, y + 22, { size: 8, bold: true, color: subOnD, maxWidth: 380 });
    pdf.text("Dashboard comercial", tx, y + 42, { size: 19, bold: true, color: onD });
    pdf.text(model.periodText, tx, y + 56, { size: 8.5, color: subOnD, maxWidth: 420 });
    const rx = M + W - 18;
    pdf.text(`Pipeline: ${model.pipelineText}`, rx, y + 24, { size: 9, bold: true, color: onD, align: "right", maxWidth: 260 });
    pdf.text(`Gerado em ${model.generatedAt}`, rx, y + 38, { size: 8, color: subOnD, align: "right" });
    pdf.rect(rx - 60, y + 47, 60, 4, { fill: P, r: 2 });
    y += h + 4;
    pdf.rect(M, y, W, 3, { fill: P, r: 1.5 });
    y += 3 + GAP + 2;
  };
  // Páginas seguintes: linha fina com empresa e período.
  const pageHeader = () => {
    pdf.text(`${model.orgName} · Dashboard comercial`, M, y + 10, { size: 9, bold: true, color: INK });
    pdf.text(model.periodText, M + W, y + 10, { size: 8, color: MUTED, align: "right", maxWidth: 420 });
    pdf.rect(M, y + 16, W, 2, { fill: P, r: 1 });
    y += 28;
  };

  header();

  /* ---------- Indicadores ---------- */
  {
    const n = model.kpis.length + 1;
    const cw = (W - GAP * (n - 1)) / n;
    const h = 86;
    model.kpis.forEach((k, i) => {
      const x = M + i * (cw + GAP);
      panel(x, y, cw, h);
      pdf.text(k.label, x + 12, y + 18, { size: 8.5, bold: true, color: MUTED, maxWidth: cw - 70 });
      if (k.delta) {
        const t = k.delta.text.replace("▲ ", "+").replace("▼ ", "-");
        const tw = textWidth(t, 7.5, true) + 12;
        const fg = k.delta.tone === "up" ? UP : k.delta.tone === "down" ? DOWN : MUTED;
        pdf.rect(x + cw - 12 - tw, y + 9, tw, 13, { fill: mix(fg, "#FFFFFF", 0.88), r: 6.5 });
        pdf.text(t, x + cw - 12 - tw / 2, y + 18.5, { size: 7.5, bold: true, color: fg, align: "center" });
      }
      const vw = pdf.text(k.value, x + 12, y + 47, { size: 21, bold: true, color: INK });
      if (k.extra) pdf.text(`· ${k.extra}`, x + 16 + vw, y + 47, { size: 9, bold: true, color: MUTED, maxWidth: cw - vw - 28 });
      pdf.text(k.hint, x + 12, y + 74, { size: 7.5, color: MUTED, maxWidth: cw - 90 });
      spark(pdf, k.spark, x + cw - 82, y + 56, 70, 22, P);
    });
    const x = M + (n - 1) * (cw + GAP);
    pdf.rect(x, y, cw, h, { fill: D, r: 10 });
    pdf.text("Em negociação", x + 12, y + 18, { size: 8.5, bold: true, color: subOnD });
    pdf.text(model.negotiation.value, x + 12, y + 47, { size: 21, bold: true, color: onD, maxWidth: cw - 24 });
    const chip = `${model.negotiation.leads} leads`;
    const chw = textWidth(chip, 8, true) + 14;
    pdf.rect(x + 12, y + 62, chw, 15, { fill: P, r: 7.5 });
    pdf.text(chip, x + 12 + chw / 2, y + 72.5, { size: 8, bold: true, color: onColor(P), align: "center" });
    pdf.text("em etapas abertas", x + 18 + chw, y + 72.5, { size: 8, color: subOnD });
    y += h + GAP;
  }

  /* ---------- Evolução + funil ---------- */
  {
    const h = 236;
    const w1 = (W - GAP) * 0.62, w2 = W - GAP - w1;
    const x1 = M, x2 = M + w1 + GAP;
    panel(x1, y, w1, h);
    title("Evolução", x1 + 14, y + 10, model.evolution.subtitle, w1 - 180);
    // legenda
    const lx = x1 + w1 - 14;
    pdf.text("Ganhos", lx, y + 22, { size: 8, bold: true, color: MUTED, align: "right" });
    const gw = textWidth("Ganhos", 8, true);
    pdf.rect(lx - gw - 18, y + 18.5, 13, 2.5, { fill: D, r: 1 });
    const lw2 = textWidth("Leads novos", 8, true);
    pdf.text("Leads novos", lx - gw - 26, y + 22, { size: 8, bold: true, color: MUTED, align: "right" });
    pdf.rect(lx - gw - 26 - lw2 - 14, y + 15, 9, 9, { fill: mix(P, "#FFFFFF", 0.55), r: 2 });
    chart(pdf, model.evolution.weeks, x1 + 14, y + 44, w1 - 28, h - 56, P, D);

    panel(x2, y, w2, h);
    title("Funil de conversão", x2 + 14, y + 10, "Leads do período em cada etapa", w2 - 28);
    const top = model.funnel[0]?.value ?? 0;
    let fy = y + 50;
    const fw = w2 - 28;
    model.funnel.forEach((f, i) => {
      pdf.text(f.label, x2 + 14, fy, { size: 8.5, bold: true, color: INK, maxWidth: fw - 70 });
      pdf.text(String(f.value), x2 + 14 + fw, fy, { size: 8.5, bold: true, color: INK, align: "right" });
      if (i > 0) {
        const vw = textWidth(String(f.value), 8.5, true);
        pdf.text(top ? `${Math.round((f.value / top) * 100)}%` : "—", x2 + 14 + fw - vw - 8, fy, { size: 8, bold: true, color: accentText, align: "right" });
      }
      pdf.rect(x2 + 14, fy + 5, fw, 5.5, { fill: SOFT, r: 2.75 });
      const ww = top ? Math.max(f.value ? 4 : 0, (f.value / top) * fw) : 0;
      pdf.rect(x2 + 14, fy + 5, ww, 5.5, { fill: mix(P, "#FFFFFF", 0.5 - (i / Math.max(1, model.funnel.length - 1)) * 0.5), r: 2.75 });
      fy += 27;
    });
    pdf.line(x2 + 14, y + h - 28, x2 + w2 - 14, y + h - 28, BORDER);
    pdf.text("Conversão total · % sobre os leads do período", x2 + 14, y + h - 12, { size: 8, color: MUTED, maxWidth: fw - 50 });
    pdf.text(model.conversion, x2 + w2 - 14, y + h - 12, { size: 9.5, bold: true, color: INK, align: "right" });
    y += h + GAP;
  }

  const R = model.report;
  const section = (t: string, sub: string | undefined, need: number) => {
    ensure(need + 34);
    pdf.text(t, M, y + 12, { size: 13, bold: true, color: INK });
    pdf.rect(M, y + 17, 26, 2.5, { fill: P, r: 1.25 });
    if (sub) pdf.text(sub, M + W, y + 12, { size: 8.5, color: MUTED, align: "right", maxWidth: W - textWidth(t, 13, true) - 30 });
    y += 30;
  };
  type Col = { label: string; w: number; align?: "left" | "right" | "center"; bold?: boolean };
  const table = (cols: Col[], rows: string[][], opts: { color?: (r: number, c: number) => string | undefined; empty?: string } = {}) => {
    const total = cols.reduce((a, c) => a + c.w, 0);
    const xs: number[] = [];
    let acc = M;
    for (const c of cols) { xs.push(acc); acc += (c.w / total) * W; }
    const widths = cols.map((c) => (c.w / total) * W);
    const head = () => {
      pdf.rect(M, y, W, 18, { fill: D, r: 5 });
      cols.forEach((c, i) => {
        const tx = c.align === "right" ? xs[i]! + widths[i]! - 7 : c.align === "center" ? xs[i]! + widths[i]! / 2 : xs[i]! + 7;
        pdf.text(c.label, tx, y + 12, { size: 7.3, bold: true, color: onD, align: c.align, maxWidth: widths[i]! - 10 });
      });
      y += 20;
    };
    if (!rows.length) { pdf.text(opts.empty ?? "Nenhum registro.", M + 4, y + 10, { size: 9, color: MUTED }); y += 20 + GAP; return; }
    ensure(40);
    head();
    rows.forEach((r, ri) => {
      if (y + 16 > pdf.height - M - 14) { pdf.addPage(); y = M; pageHeader(); head(); }
      if (ri % 2 === 1) pdf.rect(M, y, W, 16, { fill: "#F7F9F9" });
      r.forEach((cell, i) => {
        const c = cols[i]!;
        const tx = c.align === "right" ? xs[i]! + widths[i]! - 7 : c.align === "center" ? xs[i]! + widths[i]! / 2 : xs[i]! + 7;
        pdf.text(cell, tx, y + 11, { size: 7.8, bold: !!c.bold, color: opts.color?.(ri, i) ?? INK, align: c.align, maxWidth: widths[i]! - 10 });
      });
      y += 16;
    });
    y += GAP;
  };

  if (R) {
    // Análise: começa em página nova (resumo executivo).
    pdf.addPage(); y = M; pageHeader();
    section("Análise do período", "Leitura automática dos números deste relatório", 40);
    const toneColor = { good: UP, warn: "#D97706", bad: DOWN, info: MUTED } as const;
    const colW = (W - GAP) / 2;
    const half = Math.ceil(R.insights.length / 2);
    const startY = y;
    let maxY = y;
    R.insights.forEach((ins, i) => {
      const col = i < half ? 0 : 1;
      if (i === half) y = startY;
      const x = M + col * (colW + GAP);
      const lines = wrapLines(ins.text, 9, colW - 30);
      const h = 12 + lines.length * 12;
      pdf.rect(x, y, colW, h, { fill: mix(toneColor[ins.tone], "#FFFFFF", 0.93), r: 7 });
      pdf.rect(x, y, 4, h, { fill: toneColor[ins.tone], r: 2 });
      lines.forEach((ln, li) => pdf.text(ln, x + 14, y + 15 + li * 12, { size: 9, color: INK }));
      y += h + 6;
      maxY = Math.max(maxY, y);
    });
    y = maxY + GAP;

    if (R.goal && R.goal.steps.length) {
      const g = R.goal;
      section(g.title, `Objetivo: ${g.objective}`, 60 + g.steps.length * 22);
      const lw = 150, nw = 150;
      const bw = W - lw - nw;
      const top = g.steps[0]!.count || 1;
      g.steps.forEach((st, i) => {
        const fill = mix(P, D, Math.min(0.6, (i / Math.max(1, g.steps.length - 1)) * 0.6));
        pdf.text(st.label, M, y + 12, { size: 9, bold: true, color: INK, maxWidth: lw - 10 });
        const w = Math.max(st.count ? 4 : 0, (st.count / top) * bw);
        pdf.rect(M + lw, y + 2, bw, 15, { fill: SOFT, r: 4 });
        pdf.rect(M + lw, y + 2, w, 15, { fill, r: 4 });
        const label = `${st.count}`;
        const inside = w > textWidth(label, 8.5, true) + 12;
        pdf.text(label, inside ? M + lw + w - 6 : M + lw + w + 5, y + 12.5, { size: 8.5, bold: true, color: inside ? onColor(fill) : INK, align: inside ? "right" : "left" });
        const info = `${st.pct}% do total${st.pass != null ? ` · ${st.pass}% passaram` : ""}${st.target != null ? ` · meta ${st.target}` : ""}`;
        pdf.text(info, M + W, y + 12.5, { size: 8, color: st.below ? DOWN : MUTED, align: "right", maxWidth: nw - 8 });
        y += 22;
      });
      const ex = g.exits.filter((e) => e.count > 0).map((e) => `${e.label}: ${e.count}`).join("   ·   ");
      if (ex || g.worst) {
        pdf.text([ex && `Saídas — ${ex}`, g.worst && `Gargalo: ${g.worst}`].filter(Boolean).join("      "), M, y + 10, { size: 8.5, color: MUTED, maxWidth: W });
        y += 18;
      }
      y += GAP;
    }
    // O restante da visão padrão segue em página nova.
    pdf.addPage(); y = M; pageHeader();
  }

  /* ---------- Kanban agora ---------- */
  {
    const perRow = 8;
    const cardH = 64;
    const groupsH = model.kanban.groups.map((g) => (g.name ? 18 : 0) + 14 + Math.ceil(g.stages.length / perRow) * (cardH + 8));
    ensure(44 + (groupsH[0] ?? 0) + 6);
    let start = y;
    // A moldura do painel é desenhada no fim (a altura só se sabe depois), uma por página.
    const chunks: { page: number; y: number; h: number }[] = [];
    title("Kanban agora", M + 14, y + 10, model.kanban.subtitle, W - 28);
    let ky = y + 44;
    const cw = (W - 28 - 8 * (perRow - 1)) / perRow;
    model.kanban.groups.forEach((g, gi) => {
      const gh = groupsH[gi]!;
      if (ky + gh > pdf.height - M - 14) {
        chunks.push({ page: pdf.pageCount - 1, y: start, h: ky - start + 4 });
        pdf.addPage(); y = M; pageHeader(); ky = y + 10; start = y;
      }
      if (g.name) {
        const nw = pdf.text(g.name, M + 14, ky + 9, { size: 9.5, bold: true, color: INK, maxWidth: 300 });
        if (g.subtitle) pdf.text(g.subtitle, M + 22 + nw, ky + 9, { size: 8.5, color: MUTED, maxWidth: W - nw - 50 });
        ky += 18;
      }
      const total = g.stages.reduce((a, s) => a + s.count, 0);
      if (total > 0) {
        let bx = M + 14;
        const bw = W - 28 - 2 * (g.stages.filter((s) => s.count > 0).length - 1);
        for (const s of g.stages.filter((s) => s.count > 0)) {
          const w = (s.count / total) * bw;
          pdf.rect(bx, ky, w, 6, { fill: s.color, r: w > 6 ? 3 : 0 });
          bx += w + 2;
        }
      }
      ky += 14;
      g.stages.forEach((s, i) => {
        const cx = M + 14 + (i % perRow) * (cw + 8);
        const cy = ky + Math.floor(i / perRow) * (cardH + 8);
        const bg = s.kind === "ganho" ? mix(P, "#FFFFFF", 0.93) : s.kind === "aberta" ? "#FFFFFF" : SOFT;
        pdf.rect(cx, cy, cw, cardH, { fill: bg, stroke: BORDER, r: 8, lineWidth: 0.7 });
        pdf.rect(cx, cy, cw, 3.5, { fill: s.color, r: 1.75 });
        pdf.text(s.name, cx + 8, cy + 16, { size: 7.5, bold: true, color: MUTED, maxWidth: cw - 14 });
        pdf.text(String(s.count), cx + 8, cy + 36, { size: 16, bold: true, color: s.kind === "ganho" ? accentText : s.kind === "perdido" ? MUTED : INK });
        pdf.text(s.amount, cx + 8, cy + 47, { size: 7.5, color: MUTED, maxWidth: cw - 14 });
        pdf.text(s.foot, cx + 8, cy + 58, { size: 7.5, bold: s.kind === "aberta", color: s.kind === "aberta" ? accentText : MUTED, maxWidth: cw - 14 });
      });
      ky += Math.ceil(g.stages.length / perRow) * (cardH + 8);
    });
    chunks.push({ page: pdf.pageCount - 1, y: start, h: ky - start + 4 });
    for (const c of chunks) pdf.onPage(c.page, () => pdf.rect(M, c.y, W, c.h, { stroke: BORDER, r: 10, lineWidth: 0.8 }));
    y = ky + 4 + GAP;
  }

  /* ---------- Tags, classificação e origem ---------- */
  {
    const h = 196;
    ensure(h);
    const cw = (W - GAP * 2) / 3;
    const xs = [M, M + cw + GAP, M + (cw + GAP) * 2];

    // Por tag
    panel(xs[0]!, y, cw, h);
    title("Por tag", xs[0]! + 14, y + 10, model.tags.subtitle, cw - 28);
    if (!model.tags.rows.length) {
      wrap(pdf, model.tags.empty ?? "Nenhuma tag configurada.", xs[0]! + 14, y + 52, cw - 28, 8.5, MUTED);
    } else {
      let ty = y + 52;
      for (const t of model.tags.rows) {
        pdf.circle(xs[0]! + 17, ty - 3, 3, t.color);
        pdf.text(t.name, xs[0]! + 25, ty, { size: 8.5, bold: true, color: INK, maxWidth: cw - 110 });
        const pctT = ` · ${t.pct}%`;
        pdf.text(pctT, xs[0]! + cw - 14, ty, { size: 8.5, color: MUTED, align: "right" });
        pdf.text(String(t.count), xs[0]! + cw - 14 - textWidth(pctT, 8.5), ty, { size: 8.5, bold: true, color: INK, align: "right" });
        pdf.rect(xs[0]! + 14, ty + 5, cw - 28, 4.5, { fill: SOFT, r: 2.25 });
        pdf.rect(xs[0]! + 14, ty + 5, Math.max(t.count ? 3 : 0, ((cw - 28) * t.pct) / 100), 4.5, { fill: t.color, r: 2.25 });
        ty += 23;
      }
    }

    // Classificação
    const x2 = xs[1]!;
    panel(x2, y, cw, h);
    title("Classificação dos leads", x2 + 14, y + 10, model.classes.subtitle, cw - 28);
    const tot = model.classes.rows.reduce((a, r) => a + r.n, 0);
    if (tot > 0) {
      let bx = x2 + 14;
      const live = model.classes.rows.filter((r) => r.n > 0);
      const bw = cw - 28 - 2 * (live.length - 1);
      for (const r of live) { const w = (r.n / tot) * bw; pdf.rect(bx, y + 44, w, 7, { fill: r.color, r: w > 7 ? 3.5 : 0 }); bx += w + 2; }
    }
    const bw2 = (cw - 28 - 8) / 2;
    model.classes.rows.forEach((r, i) => {
      const bx = x2 + 14 + (i % 2) * (bw2 + 8);
      const by = y + 60 + Math.floor(i / 2) * 50;
      pdf.rect(bx, by, bw2, 44, { fill: mix(r.color, "#FFFFFF", 0.9), r: 7 });
      pdf.text(r.label, bx + 9, by + 13, { size: 8, bold: true, color: r.color });
      pdf.text(String(r.n), bx + 9, by + 29, { size: 14, bold: true, color: INK });
      pdf.text(`${r.won} ganhos · ${r.n ? Math.round((r.won / r.n) * 100) : 0}%`, bx + 9, by + 39, { size: 7, color: MUTED, maxWidth: bw2 - 14 });
    });
    if (model.classes.note) pdf.text(model.classes.note, x2 + 14, y + h - 12, { size: 8, color: MUTED, maxWidth: cw - 28 });

    // Origem
    const x3 = xs[2]!;
    panel(x3, y, cw, h);
    title("Origem dos leads", x3 + 14, y + 10, "Leads novos e conversão por canal", cw - 28);
    const cL = x3 + cw - 14 - 48, cC = x3 + cw - 14;
    pdf.text("CANAL", x3 + 14, y + 50, { size: 7, bold: true, color: MUTED });
    pdf.text("LEADS", cL, y + 50, { size: 7, bold: true, color: MUTED, align: "right" });
    pdf.text("CONV.", cC, y + 50, { size: 7, bold: true, color: MUTED, align: "right" });
    pdf.line(x3 + 14, y + 55, x3 + cw - 14, y + 55, BORDER);
    let oy = y + 70;
    if (!model.sources.rows.length) pdf.text("Nenhum lead no período.", x3 + 14, oy, { size: 8.5, color: MUTED });
    model.sources.rows.forEach((s, i) => {
      pdf.text(s.name, x3 + 14, oy, { size: 8.5, bold: true, color: INK, maxWidth: cw - 110 });
      pdf.text(String(s.n), cL, oy, { size: 8.5, color: INK, align: "right" });
      pdf.text(s.conv, cC, oy, { size: 8.5, bold: s.best, color: s.best ? accentText : INK, align: "right" });
      if (i < model.sources.rows.length - 1) pdf.line(x3 + 14, oy + 7, x3 + cw - 14, oy + 7, "#EEF2F1");
      oy += 21;
    });
    y += h + GAP;
  }

  if (R) {
    /* ---------- Tempo nas etapas ---------- */
    section("Tempo nas etapas", "Parado agora = leads em aberto, desde a entrada na etapa · Passagem = quanto ficaram até sair (saídas no período)", 120);
    const maxStuck = Math.max(1, ...R.stageTimes.map((s) => s.stuckDays));
    table(
      [
        { label: "Etapa", w: 2.4, bold: true }, { label: "Pipeline", w: 1.6 }, { label: "Leads agora", w: 0.9, align: "right" },
        { label: "Parado agora (média)", w: 1.4, align: "right" }, { label: "Mais antigo", w: 1, align: "right" }, { label: "Há 7+ dias", w: 0.9, align: "right" },
        { label: "Passagem média", w: 1.2, align: "right" }, { label: "Mediana", w: 0.9, align: "right" }, { label: "Saídas", w: 0.8, align: "right" },
      ],
      R.stageTimes.map((s) => [s.name, s.pipeline ?? "—", String(s.now), s.stuckAvg, s.stuckMax, s.kind === "aberta" ? String(s.stuck7) : "—", s.stayAvg, s.stayMedian, String(s.passages)]),
      { color: (ri, ci) => (ci === 3 && R.stageTimes[ri]!.stuckDays >= 7 ? DOWN : ci === 3 && R.stageTimes[ri]!.stuckDays >= 3 ? "#B45309" : ci === 5 && R.stageTimes[ri]!.stuck7 > 0 ? DOWN : undefined) },
    );
    // Barras: dias parados por etapa (só etapas em aberto com leads).
    const bars = R.stageTimes.filter((s) => s.kind === "aberta" && s.now > 0);
    if (bars.length) {
      ensure(30 + bars.length * 15);
      pdf.text("Dias parados em média (etapas em aberto)", M, y + 8, { size: 9, bold: true, color: INK });
      y += 16;
      for (const s of bars) {
        if (y + 15 > pdf.height - M - 14) { pdf.addPage(); y = M; pageHeader(); }
        pdf.text(fitText(`${s.name}${s.pipeline ? ` · ${s.pipeline}` : ""}`, 8, false, 200), M, y + 9, { size: 8, color: INK });
        const bw = W - 280;
        pdf.rect(M + 210, y + 2, bw, 9, { fill: SOFT, r: 3 });
        const w = Math.max(2, (s.stuckDays / maxStuck) * bw);
        pdf.rect(M + 210, y + 2, w, 9, { fill: s.stuckDays >= 7 ? DOWN : s.stuckDays >= 3 ? "#F59E0B" : P, r: 3 });
        pdf.text(s.stuckAvg, M + W, y + 9.5, { size: 8, bold: true, color: INK, align: "right" });
        y += 15;
      }
      y += GAP;
    }

    /* ---------- Atendimento ---------- */
    section("Tempo até o 1º atendimento", "Da entrada do lead até a primeira ação de uma pessoa da equipe (mover etapa, anotação, agendamento, e-mail)", 120);
    {
      const r = R.response;
      const cards = [
        ["Média", r.avg], ["Mediana", r.median], ["Atendidos em até 1 h", r.within1h],
        ["Sem atendimento", `${r.waiting}${r.waiting ? ` · mais antigo ${r.oldest}` : ""}`],
      ];
      const cw = (W - GAP * 3) / 4;
      cards.forEach(([l, v], i) => {
        const x = M + i * (cw + GAP);
        const bad = i === 3 && r.waiting > 0;
        pdf.rect(x, y, cw, 46, { fill: bad ? mix(DOWN, "#FFFFFF", 0.92) : "#FFFFFF", stroke: BORDER, r: 8 });
        pdf.text(l!, x + 10, y + 15, { size: 8, bold: true, color: bad ? DOWN : MUTED });
        pdf.text(v!, x + 10, y + 35, { size: 14, bold: true, color: bad ? DOWN : INK, maxWidth: cw - 20 });
      });
      y += 54;
      const tot = r.dist.reduce((a, d) => a + d.n, 0);
      const colors = [P, mix(P, "#FFFFFF", 0.45), "#F2C14E", "#F59E0B", DOWN, "#94A3B8"];
      if (tot > 0) {
        let bx = M;
        const live = r.dist.map((d, i) => ({ ...d, c: colors[i]! })).filter((d) => d.n > 0);
        const bw = W - 2 * (live.length - 1);
        for (const d of live) { const w = (d.n / tot) * bw; pdf.rect(bx, y, w, 9, { fill: d.c, r: w > 9 ? 4 : 0 }); bx += w + 2; }
        y += 16;
        const lw = W / r.dist.length;
        r.dist.forEach((d, i) => {
          pdf.rect(M + i * lw, y + 1, 7, 7, { fill: colors[i]!, r: 2 });
          pdf.text(`${d.label}: ${d.n} (${Math.round((d.n / tot) * 100)}%)`, M + i * lw + 11, y + 7.5, { size: 7.8, color: INK, maxWidth: lw - 14 });
        });
        y += 18;
      }
      pdf.text(`Considerados ${r.considered} leads do período (os trazidos do Kommo ficam de fora: o histórico deles não veio de lá).`, M, y + 6, { size: 7.5, color: MUTED });
      y += 14 + GAP;
    }

    /* ---------- Equipe ---------- */
    section("Desempenho por responsável", "Leads do período por quem cuida (responsável; sem ele, quem criou)", 80);
    table(
      [
        { label: "Responsável", w: 2.2, bold: true }, { label: "Leads", w: 0.8, align: "right" }, { label: "Ganhos", w: 0.8, align: "right" },
        { label: "Conversão", w: 0.9, align: "right" }, { label: "Valor ganho", w: 1.2, align: "right" }, { label: "1º atendimento", w: 1.2, align: "right" },
        { label: "Quentes em aberto", w: 1.2, align: "right" }, { label: "Parados 7+ dias", w: 1.1, align: "right" },
      ],
      R.people.map((p) => [p.name, String(p.leads), String(p.won), p.conv, p.wonValue, p.resp, String(p.hotOpen), String(p.stuck)]),
      { empty: "Sem leads no período." },
    );

    /* ---------- Classificação × resultado ---------- */
    section("Classificação dos leads × resultado", "Leads do período por classificação (lead scoring ou temperatura do card)", 80);
    table(
      [{ label: "Classificação", w: 2, bold: true }, { label: "Leads", w: 1, align: "right" }, { label: "Ganhos", w: 1, align: "right" }, { label: "Conversão", w: 1, align: "right" }, { label: "Valor ganho", w: 1.4, align: "right" }],
      R.temps.map((t) => [t.label, String(t.n), String(t.won), t.conv, t.wonValue]),
      { color: (ri, ci) => (ci === 0 ? R.temps[ri]!.color : undefined) },
    );

    /* ---------- Listas ---------- */
    section("Vendas ganhas", `${R.won.total} no período · ${R.won.value} · ${R.won.avgDays} em média da entrada ao ganho`, 70);
    table(
      [
        { label: "Lead", w: 2, bold: true }, { label: "Valor", w: 1, align: "right" }, { label: "Origem", w: 1.2 }, { label: "Classif.", w: 0.8 },
        { label: "Entrada", w: 0.8, align: "center" }, { label: "Ganho em", w: 0.8, align: "center" }, { label: "Dias", w: 0.6, align: "right" },
        { label: "Responsável", w: 1.2 }, { label: "Jornada (etapas)", w: 3 },
      ],
      R.won.rows,
      { empty: "Nenhuma venda ganha no período." },
    );
    section("Leads quentes em aberto", `${R.hot.total} leads · ordenados pelo tempo parado na etapa`, 70);
    table(
      [
        { label: "Lead", w: 2.2, bold: true }, { label: "Etapa", w: 1.6 }, { label: "Parado há", w: 0.9, align: "right" }, { label: "Última atividade", w: 1.1, align: "right" },
        { label: "Valor", w: 1, align: "right" }, { label: "Origem", w: 1.3 }, { label: "Responsável", w: 1.3 },
      ],
      R.hot.rows,
      { empty: "Nenhum lead quente em aberto.", color: (ri, ci) => (ci === 3 && R.hot.idle[ri] ? DOWN : undefined) },
    );
    section("Leads parados há 7 dias ou mais", `${R.stuck.total} leads em aberto sem sair da etapa`, 70);
    table(
      [
        { label: "Lead", w: 2.2, bold: true }, { label: "Etapa", w: 1.6 }, { label: "Parado há", w: 0.9, align: "right" }, { label: "Última atividade", w: 1.1, align: "right" },
        { label: "Classif.", w: 0.8 }, { label: "Valor", w: 1, align: "right" }, { label: "Responsável", w: 1.3 },
      ],
      R.stuck.rows,
      { empty: "Nenhum lead parado há 7 dias ou mais.", color: (_r, ci) => (ci === 2 ? DOWN : undefined) },
    );
    section("Leads perdidos no período", `${R.lost.total} perdidos${R.lost.byStage ? ` · ${R.lost.byStage}` : ""}`, 70);
    table(
      [
        { label: "Lead", w: 2.2, bold: true }, { label: "Saiu de", w: 1.6 }, { label: "Perdido em", w: 0.9, align: "center" }, { label: "Dias no funil", w: 0.9, align: "right" },
        { label: "Classif.", w: 0.8 }, { label: "Origem", w: 1.3 }, { label: "Responsável", w: 1.3 },
      ],
      R.lost.rows,
      { empty: "Nenhum lead perdido no período." },
    );
  }

  // Rodapé com número de páginas.
  const total = pdf.pageCount;
  for (let i = 0; i < total; i++) {
    pdf.onPage(i, () => {
      const fy = pdf.height - 16;
      pdf.text(`Core Suite · Dashboard comercial · ${model.orgName}`, M, fy, { size: 7, color: MUTED, maxWidth: 400 });
      pdf.text(`Página ${i + 1} de ${total}`, M + W, fy, { size: 7, color: MUTED, align: "right" });
    });
  }

  return pdf.toBytes({ title: `Dashboard comercial — ${model.orgName}` });
}

function spark(pdf: MiniPdf, vals: number[], x: number, y: number, w: number, h: number, color: string) {
  if (vals.length < 2) return;
  const mx = Math.max(...vals), mn = Math.min(...vals);
  const pts: [number, number][] = vals.map((v, i) => [x + (i * w) / (vals.length - 1), y + h - 2 - ((v - mn) / (mx - mn || 1)) * (h - 4)]);
  pdf.polyline([...pts, [x + w, y + h], [x, y + h]], color, 0, mix(color, "#FFFFFF", 0.86));
  pdf.polyline(pts, color, 1.4);
}

function chart(pdf: MiniPdf, weeks: { label: string; leads: number; ganhos: number }[], x: number, y: number, w: number, h: number, P: string, D: string) {
  const pl = 24, pb = 16;
  const cw = w - pl, ch = h - pb;
  const maxL = Math.max(4, ...weeks.map((wk) => wk.leads));
  const step = niceStep(maxL / 4);
  const top = Math.ceil(maxL / step) * step;
  for (let t = 0; t <= top; t += step) {
    const yy = y + ch - (t / top) * ch;
    pdf.line(x + pl, yy, x + w, yy, "#E8EDF0", 0.6);
    pdf.text(String(t), x + pl - 5, yy + 2.5, { size: 7, color: MUTED, align: "right" });
  }
  const n = weeks.length || 1;
  const bw = cw / n;
  const gmax = Math.max(4, Math.ceil(Math.max(0, ...weeks.map((wk) => wk.ganhos)) * 1.3));
  const pts: [number, number][] = [];
  weeks.forEach((wk, i) => {
    const bh = (wk.leads / top) * ch;
    const bx = x + pl + i * bw + bw * 0.18;
    pdf.rect(bx, y + ch - bh, bw * 0.64, bh, { fill: i === n - 1 ? P : mix(P, "#FFFFFF", 0.55), r: Math.min(3, bh / 2) });
    pdf.text(wk.label, x + pl + i * bw + bw / 2, y + h - 3, { size: 6.5, color: MUTED, align: "center" });
    pts.push([x + pl + i * bw + bw / 2, y + ch - (wk.ganhos / gmax) * ch]);
  });
  pdf.polyline(pts, D, 1.6);
  for (const [px, py] of pts) pdf.circle(px, py, 2.2, D);
}

function niceStep(v: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function wrap(pdf: MiniPdf, s: string, x: number, y: number, w: number, size: number, color: string) {
  const words = s.split(/\s+/);
  let line = "";
  let yy = y;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) > w && line) { pdf.text(line, x, yy, { size, color }); yy += size * 1.4; line = word; }
    else line = next;
  }
  if (line) pdf.text(fitText(line, size, false, w), x, yy, { size, color });
}

function wrapLines(s: string, size: number, w: number, bold = false): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, bold) > w && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}
