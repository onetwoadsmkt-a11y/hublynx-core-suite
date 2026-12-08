import { BOLD, REGULAR } from "./helvetica-widths";

/**
 * Gerador de PDF vetorial pequeno, sem dependências (Helvetica/Helvetica-Bold com
 * acentos via WinAnsi, retângulos arredondados, linhas, círculos e imagem JPEG).
 * Coordenadas em pontos com origem no canto superior esquerdo da página.
 */

export type Align = "left" | "right" | "center";
export type TextOpts = { size?: number; bold?: boolean; color?: string; align?: Align; maxWidth?: number };

const CP1252_EXTRA: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89,
  "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95,
  "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};
const REPLACE: Record<string, string> = { "−": "-", "→": "->", "▲": "+", "▼": "-", " ": " ", " ": " ", "≈": "~" };

/** Texto → códigos WinAnsi (o que não existe vira "?"). */
export function winAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch0 of s) {
    const ch = REPLACE[ch0] ?? ch0;
    for (const ch1 of ch) {
      const c = ch1.codePointAt(0)!;
      if (c >= 32 && c < 127) out.push(c);
      else if (c >= 0xa0 && c <= 0xff) out.push(c);
      else if (CP1252_EXTRA[ch1] != null) out.push(CP1252_EXTRA[ch1]!);
      else out.push(63);
    }
  }
  return out;
}

export function textWidth(s: string, size: number, bold = false): number {
  const t = bold ? BOLD : REGULAR;
  let w = 0;
  for (const c of winAnsi(s)) w += t[c - 32] ?? 556;
  return (w * size) / 1000;
}

/** Corta o texto com "…" para caber na largura. */
export function fitText(s: string, size: number, bold: boolean, maxWidth: number): string {
  if (textWidth(s, size, bold) <= maxWidth) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(s.slice(0, mid) + "…", size, bold) <= maxWidth) lo = mid; else hi = mid - 1;
  }
  return s.slice(0, lo).trimEnd() + "…";
}

export function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");

/** Mistura a cor com outra (t = 0 → a, 1 → b). Usado no lugar de transparência. */
export function mix(a: string, b: string, t: number): string {
  const x = hexRgb(a), y = hexRgb(b);
  return toHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}

export function luminance(hex: string): number {
  const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hexRgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** Texto legível sobre a cor: escuro em cores claras, branco nas escuras. */
export const onColor = (bg: string, dark = "#0B1630") => (luminance(bg) > 0.4 ? dark : "#FFFFFF");

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (hex: string) => hexRgb(hex).map((v) => n2(v / 255)).join(" ");

type Img = { id: string; bytes: Uint8Array; w: number; h: number };

export class MiniPdf {
  readonly width: number;
  readonly height: number;
  private pages: string[][] = [];
  private images: Img[] = [];

  constructor(width = 841.89, height = 595.28) {
    this.width = width;
    this.height = height;
    this.addPage();
  }

  get pageCount() { return this.pages.length; }
  private get ops() { return this.pages[this.pages.length - 1]!; }
  private Y(y: number) { return this.height - y; }

  addPage() { this.pages.push([]); }
  /** Volta a escrever numa página já criada (ex.: rodapé com o total de páginas). */
  onPage(index: number, draw: () => void) {
    const keep = this.pages;
    const moved = keep.splice(index, 1)[0]!;
    keep.push(moved);
    draw();
    keep.splice(index, 0, keep.pop()!);
  }

  private path(x: number, y: number, w: number, h: number, r: number) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (!r) return `${n2(x)} ${n2(this.Y(y + h))} ${n2(w)} ${n2(h)} re`;
    const k = r * 0.5523;
    const x2 = x + w, y2 = y + h;
    const P = (px: number, py: number) => `${n2(px)} ${n2(this.Y(py))}`;
    return [
      `${P(x + r, y)} m`,
      `${P(x2 - r, y)} l`, `${P(x2 - r + k, y)} ${P(x2, y + r - k)} ${P(x2, y + r)} c`,
      `${P(x2, y2 - r)} l`, `${P(x2, y2 - r + k)} ${P(x2 - r + k, y2)} ${P(x2 - r, y2)} c`,
      `${P(x + r, y2)} l`, `${P(x + r - k, y2)} ${P(x, y2 - r + k)} ${P(x, y2 - r)} c`,
      `${P(x, y + r)} l`, `${P(x, y + r - k)} ${P(x + r - k, y)} ${P(x + r, y)} c`, "h",
    ].join(" ");
  }

  rect(x: number, y: number, w: number, h: number, o: { fill?: string; stroke?: string; lineWidth?: number; r?: number } = {}) {
    if (w <= 0 || h <= 0) return;
    const parts = ["q"];
    if (o.fill) parts.push(`${rgb(o.fill)} rg`);
    if (o.stroke) parts.push(`${rgb(o.stroke)} RG ${n2(o.lineWidth ?? 0.75)} w`);
    parts.push(this.path(x, y, w, h, o.r ?? 0));
    parts.push(o.fill && o.stroke ? "B" : o.fill ? "f" : "S", "Q");
    this.ops.push(parts.join(" "));
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, width = 0.75) {
    this.ops.push(`q ${rgb(color)} RG ${n2(width)} w 1 J ${n2(x1)} ${n2(this.Y(y1))} m ${n2(x2)} ${n2(this.Y(y2))} l S Q`);
  }

  polyline(pts: [number, number][], color: string, width = 1.5, fill?: string) {
    if (pts.length < 2) return;
    const d = pts.map(([x, y], i) => `${n2(x)} ${n2(this.Y(y))} ${i ? "l" : "m"}`).join(" ");
    if (fill) this.ops.push(`q ${rgb(fill)} rg ${d} h f Q`);
    else this.ops.push(`q ${rgb(color)} RG ${n2(width)} w 1 j 1 J ${d} S Q`);
  }

  circle(cx: number, cy: number, r: number, fill: string) {
    this.rect(cx - r, cy - r, r * 2, r * 2, { fill, r });
  }

  /** y = linha de base do texto. */
  text(s: string, x: number, y: number, o: TextOpts = {}) {
    const size = o.size ?? 10;
    const bold = !!o.bold;
    let str = s ?? "";
    if (o.maxWidth) str = fitText(str, size, bold, o.maxWidth);
    const w = textWidth(str, size, bold);
    const left = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    const bytes = winAnsi(str)
      .map((c) => (c === 40 || c === 41 || c === 92 ? "\\" + String.fromCharCode(c) : c > 126 ? "\\" + c.toString(8).padStart(3, "0") : String.fromCharCode(c)))
      .join("");
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${n2(size)} Tf ${rgb(o.color ?? "#0B1630")} rg ${n2(left)} ${n2(this.Y(y))} Td (${bytes}) Tj ET`);
    return w;
  }

  /** Imagem JPEG (bytes do arquivo), desenhada em x,y com largura/altura dadas. */
  jpeg(bytes: Uint8Array, pxW: number, pxH: number, x: number, y: number, w: number, h: number) {
    const id = `Im${this.images.length + 1}`;
    this.images.push({ id, bytes, w: pxW, h: pxH });
    this.ops.push(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(this.Y(y + h))} cm /${id} Do Q`);
  }

  toBytes(meta: { title?: string } = {}): Uint8Array {
    const enc = new TextEncoder();
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let len = 0;
    const push = (b: Uint8Array | string) => {
      const u = typeof b === "string" ? latin1(b) : b;
      chunks.push(u);
      len += u.length;
    };
    const latin1 = (s: string) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
    const obj = (n: number, body: string | (() => void)) => {
      offsets[n] = len;
      push(`${n} 0 obj\n`);
      if (typeof body === "string") push(body); else body();
      push("\nendobj\n");
    };

    const np = this.pages.length;
    const firstImg = 5;
    const firstPage = firstImg + this.images.length;
    const total = firstPage + np * 2 - 1;

    push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    const kids = Array.from({ length: np }, (_, i) => `${firstPage + i * 2} 0 R`).join(" ");
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${np} >>`);
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const xo = this.images.map((im, i) => `/${im.id} ${firstImg + i} 0 R`).join(" ");
    this.images.forEach((im, i) =>
      obj(firstImg + i, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`);
        push(im.bytes);
        push("\nendstream");
      }),
    );
    this.pages.forEach((ops, i) => {
      const pn = firstPage + i * 2;
      obj(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(this.width)} ${n2(this.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo ? ` /XObject << ${xo} >>` : ""} >> /Contents ${pn + 1} 0 R >>`);
      const content = ops.join("\n");
      obj(pn + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    const info = total + 1;
    const title = winAnsi(meta.title ?? "Relatório").map((c) => (c === 40 || c === 41 || c === 92 ? "\\" + String.fromCharCode(c) : c > 126 ? "\\" + c.toString(8).padStart(3, "0") : String.fromCharCode(c))).join("");
    obj(info, `<< /Title (${title}) /Producer (Core Suite) >>`);

    const xref = len;
    let x = `xref\n0 ${info + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= info; i++) x += `${String(offsets[i] ?? 0).padStart(10, "0")} 00000 n \n`;
    push(x);
    push(`trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    void enc;

    const out = new Uint8Array(len);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}
