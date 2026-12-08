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
