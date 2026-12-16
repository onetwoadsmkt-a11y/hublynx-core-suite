import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatarValor, type Grafico } from "./grafico";

export const CORES_GRAFICO = ["#00594d", "#10b981", "#0ea5e9", "#f59e0b", "#ef4444", "#8b5cf6", "#64748b", "#14b8a6", "#ec4899", "#84cc16"];

// Tamanho fixo (sem ResponsiveContainer) para o SVG sair igual no chat e no PDF.
export function GraficoCoreAI({ g, id }: { g: Grafico; id: string }) {
  const fmt = (v: number) => formatarValor(Number(v), g.unidade);
  const muitos = g.dados.length > 6;
  const largura = 440;
  const altura = g.tipo === "pizza" ? 260 : g.tipo === "barra" && muitos ? Math.max(220, g.dados.length * 26 + 40) : 230;
  return (
    <figure className="my-2 rounded-xl border border-slate-200 bg-white p-2" data-grafico={id}>
      <figcaption className="mb-1 px-1 text-xs font-bold text-[#102a34]">{g.titulo}</figcaption>
      <div className="overflow-x-auto">
        {g.tipo === "pizza" ? (
          <PieChart width={largura} height={altura}>
            <Pie data={g.dados} dataKey="valor" nameKey="nome" cx="40%" cy="50%" outerRadius={95} isAnimationActive={false}
              label={({ percent }) => (percent * 100).toFixed(0) + "%"}>
              {g.dados.map((_, i) => (
                <Cell key={i} fill={CORES_GRAFICO[i % CORES_GRAFICO.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(v: number) => fmt(v)} />
            <Legend layout="vertical" align="right" verticalAlign="middle" wrapperStyle={{ fontSize: 11 }} />
          </PieChart>
        ) : g.tipo === "linha" ? (
          <LineChart width={largura} height={altura} data={g.dados} margin={{ top: 16, right: 16, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="nome" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 10 }} width={56} tickFormatter={fmt} />
            <Tooltip formatter={(v: number) => fmt(v)} />
            <Line type="monotone" dataKey="valor" stroke="#00594d" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false}>
              {g.dados.length <= 12 && <LabelList dataKey="valor" position="top" fontSize={10} formatter={fmt} />}
            </Line>
          </LineChart>
        ) : muitos ? (
          <BarChart layout="vertical" width={largura} height={altura} data={g.dados} margin={{ top: 4, right: 70, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="nome" width={130} tick={{ fontSize: 10 }} />
            <Tooltip formatter={(v: number) => fmt(v)} />
            <Bar dataKey="valor" fill="#00594d" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey="valor" position="right" fontSize={10} formatter={fmt} />
            </Bar>
          </BarChart>
        ) : (
          <BarChart width={largura} height={altura} data={g.dados} margin={{ top: 18, right: 8, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="nome" tick={{ fontSize: 10 }} interval={0} />
            <YAxis tick={{ fontSize: 10 }} width={56} tickFormatter={fmt} />
            <Tooltip formatter={(v: number) => fmt(v)} />
            <Bar dataKey="valor" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {g.dados.map((_, i) => (
                <Cell key={i} fill={CORES_GRAFICO[i % CORES_GRAFICO.length]} />
              ))}
              <LabelList dataKey="valor" position="top" fontSize={10} formatter={fmt} />
            </Bar>
          </BarChart>
        )}
      </div>
    </figure>
  );
}
