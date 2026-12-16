// 15/12/2026: exporta a conversa (ou uma resposta) do Core AI em PDF, com os gráficos desenhados no chat.
import jsPDF from "jspdf";
import { partesDaResposta } from "./grafico";
import { rotuloTemp, type LeadLinha } from "./lista";

type Turno = { question: string; answer: string; lista?: { linhas: LeadLinha[] }; ajuda?: { tema: string; artigo: { title: string; steps: { title: string; text: string }[] } }[] };

async function svgParaPng(svg: SVGSVGElement): Promise<{ url: string; w: number; h: number } | null> {
  try {
    const w = svg.width.baseVal.value || svg.clientWidth || 440;
    const h = svg.height.baseVal.value || svg.clientHeight || 230;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(w));
    clone.setAttribute("height", String(h));
    clone.style.fontFamily = "Helvetica, Arial, sans-serif";
    const texto = new XMLSerializer().serializeToString(clone);
    const img = new Image();
    const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(texto);
    await new Promise<void>((ok, erro) => {
      img.onload = () => ok();
      img.onerror = () => erro(new Error("svg"));
      img.src = src;
    });
    const escala = 2;
    const canvas = document.createElement("canvas");
    canvas.width = w * escala;
    canvas.height = h * escala;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { url: canvas.toDataURL("image/png"), w, h };
  } catch {
    return null;
  }
}

// Legenda da pizza é HTML (não SVG): escreve no PDF a partir dos dados.
function limpar(t: string) {
  return t
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/[^\u0000-ÿ–—•…]/g, "") // jsPDF/helvetica: só Latin-1
    .replace(/•/g, "-");
}

export async function exportarCoreAIPdf(turnos: Turno[], raiz: HTMLElement | null, indices?: number[]) {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const L = pdf.internal.pageSize.getWidth();
  const A = pdf.internal.pageSize.getHeight();
  const M = 14;
  const largura = L - M * 2;
  let y = M;

  const novaPagina = (precisa: number) => {
    if (y + precisa > A - 14) {
      pdf.addPage();
      y = M;
    }
  };

  pdf.setFillColor(0, 68, 61);
  pdf.rect(0, 0, L, 20, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text("Hublynx · Core AI", M, 12.5);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }), L - M, 12.5, { align: "right" });
  y = 28;
  pdf.setTextColor(16, 42, 52);

  const lista = indices ?? turnos.map((_, i) => i);
  for (const i of lista) {
    const t = turnos[i];
    if (!t?.answer) continue;
    // Pergunta
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10.5);
    const pergunta = pdf.splitTextToSize("Pergunta: " + limpar(t.question), largura);
    novaPagina(pergunta.length * 5 + 4);
    pdf.setTextColor(0, 89, 77);
    pdf.text(pergunta, M, y);
    y += pergunta.length * 5 + 2;
    pdf.setTextColor(16, 42, 52);

    let g = 0;
    for (const parte of partesDaResposta(t.answer)) {
      if (parte.tipo === "texto") {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9.5);
        for (const linha of pdf.splitTextToSize(limpar(parte.texto), largura) as string[]) {
          novaPagina(5);
          pdf.text(linha, M, y);
          y += 4.4;
        }
        y += 2;
        continue;
      }
      const fig = raiz?.querySelector<HTMLElement>(`[data-grafico="${i}-${g}"]`);
      g++;
      const svg = fig?.querySelector<SVGSVGElement>("svg.recharts-surface");
      const png = svg ? await svgParaPng(svg) : null;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      if (!png) {
        // sem o desenho na tela: tabela simples com os dados
        novaPagina(8);
        pdf.text(limpar(parte.grafico.titulo), M, y);
        y += 5;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        for (const d of parte.grafico.dados) {
          novaPagina(5);
          pdf.text(limpar(d.nome), M + 2, y);
          pdf.text(d.valor.toLocaleString("pt-BR"), L - M, y, { align: "right" });
          y += 4.4;
        }
        y += 3;
        continue;
      }
      const wMm = Math.min(largura, 150);
      const hMm = (png.h / png.w) * wMm;
      novaPagina(hMm + 10);
      pdf.text(limpar(parte.grafico.titulo), M, y);
      y += 3;
      pdf.addImage(png.url, "PNG", M, y, wMm, hMm);
      y += hMm + 2;
      if (parte.grafico.tipo === "pizza") {
        const total = parte.grafico.dados.reduce((s, d) => s + d.valor, 0) || 1;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8.5);
        for (const d of parte.grafico.dados) {
          novaPagina(4.5);
          pdf.text(`${limpar(d.nome)}: ${d.valor.toLocaleString("pt-BR")} (${((d.valor / total) * 100).toFixed(0)}%)`, M + 2, y);
          y += 4;
        }
      }
      y += 4;
    }
    // guias da Central de ajuda da resposta
    for (const g of t.ajuda ?? []) {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      novaPagina(7);
      pdf.text(limpar(g.artigo.title + " (" + g.tema + ")"), M, y);
      y += 5;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9.5);
      g.artigo.steps.forEach((s, k) => {
        for (const linha of pdf.splitTextToSize(limpar(`${k + 1}. ${s.title}. ${s.text}`), largura - 3) as string[]) {
          novaPagina(5);
          pdf.text(linha, M + 2, y);
          y += 4.4;
        }
      });
      y += 3;
    }
    // lista de leads da resposta (até 500 linhas no PDF; a lista completa sai em Excel/CSV)
    if (t.lista?.linhas.length) {
      const colunas: [string, number][] = [["Lead", 0.3], ["Etapa", 0.22], ["Class.", 0.14], ["Próxima ação", 0.34]];
      const cab = () => {
        novaPagina(7);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8.5);
        pdf.setFillColor(236, 244, 242);
        pdf.rect(M, y - 3.6, largura, 5.2, "F");
        let x = M + 1;
        for (const [c, w] of colunas) { pdf.text(limpar(c), x, y); x += largura * w; }
        y += 5;
        pdf.setFont("helvetica", "normal");
      };
      cab();
      for (const l of t.lista.linhas.slice(0, 500)) {
        if (y + 4.4 > A - 14) { pdf.addPage(); y = M; cab(); }
        const prox = [l.acao_vencida ? "VENCIDA" : "", l.proxima_acao ?? "", l.proxima_acao_em ? new Date(l.proxima_acao_em).toLocaleDateString("pt-BR") : ""].filter(Boolean).join(" · ") || "sem próxima ação";
        const cels = [l.nome, l.etapa ?? "", [rotuloTemp(l.classificacao), l.pontuacao != null ? Math.round(l.pontuacao) + " pts" : ""].filter(Boolean).join(" "), prox];
        let x = M + 1;
        cels.forEach((v, k) => {
          const w = largura * colunas[k][1] - 2;
          const txt = pdf.splitTextToSize(limpar(String(v)), w)[0] ?? "";
          if (k === 3 && l.acao_vencida) pdf.setTextColor(185, 28, 28);
          pdf.text(txt, x, y);
          pdf.setTextColor(16, 42, 52);
          x += largura * colunas[k][1];
        });
        y += 4.4;
      }
      if (t.lista.linhas.length > 500) {
        pdf.text(`+ ${t.lista.linhas.length - 500} leads (baixe a lista completa em Excel/CSV no chat).`, M, y);
        y += 4.4;
      }
    }
    y += 3;
    novaPagina(4);
    pdf.setDrawColor(226, 232, 240);
    pdf.line(M, y, L - M, y);
    y += 6;
  }

  const paginas = pdf.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    pdf.setPage(p);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Página ${p} de ${paginas} · Gerado pelo Core AI da Hublynx`, L / 2, A - 7, { align: "center" });
  }
  pdf.save(`core-ai-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.pdf`);
}
