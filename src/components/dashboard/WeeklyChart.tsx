import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Week = { label: string; leads: number; ganhos: number; periodo?: string };

/** Leads novos (barras) × ganhos (linha) das últimas 12 semanas — carregado sob demanda. */
export default function WeeklyChart({ weeks }: { weeks: Week[] }) {
  const x = { weeks };
  return (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={x.weeks} margin={{ top: 8, right: 0, left: -22, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
                <YAxis yAxisId="l" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} allowDecimals={false} />
                <YAxis yAxisId="g" orientation="right" hide allowDecimals={false} domain={[0, (max: number) => Math.max(4, Math.ceil(max * 1.3))]} />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  contentStyle={{ fontSize: 12, borderRadius: 10, border: "1px solid var(--border)", background: "var(--card)", color: "var(--foreground)" }}
                  labelFormatter={(_, p) => (p?.[0]?.payload?.periodo as string) ?? ""}
                  formatter={(v: number, name: string) => [v, name === "leads" ? "Leads novos" : "Ganhos"]}
                />
                <Bar yAxisId="l" dataKey="leads" radius={[4, 4, 0, 0]} maxBarSize={36}>
                  {x.weeks.map((_, i) => (
                    <Cell key={i} fill="var(--primary)" fillOpacity={i === 11 ? 1 : 0.38} />
                  ))}
                </Bar>
                <Line yAxisId="g" dataKey="ganhos" type="monotone" stroke="var(--foreground)" strokeWidth={2.25} dot={{ r: 3, fill: "var(--foreground)" }} activeDot={{ r: 5 }} />
              </ComposedChart>
            </ResponsiveContainer>
  );
}
