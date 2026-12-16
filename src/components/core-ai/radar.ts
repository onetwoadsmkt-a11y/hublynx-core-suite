import { norm } from "./lista.ts";

export const radarReasons = {
  vencido: "Próxima ação vencida",
  hoje: "Próxima ação hoje",
  sem_contato: "Sem contato nem ação registrados",
} as const;

export type RadarItem = {
  id: string;
  nome: string;
  funil: string;
  etapa: string;
  motivo: keyof typeof radarReasons;
};

export type Radar = {
  checked_at: string;
  local_date: string;
  total_abertos: number;
  vencidos: number;
  hoje: number;
  sem_contato: number;
  fontes: string[];
  funis: string[];
  itens: RadarItem[];
};

// Intentionally narrow. Questions with additional filters stay on the existing router.
export function pedeRadar(question: string): boolean {
  return /^(?:(?:abra|abrir|mostre|mostrar|exiba|quero ver|me mostre) (?:o )?)?radar de atendimentos?$/.test(norm(question)) ||
    /^quem (?:eu devo priorizar|precisa de retorno|devo atender|devo priorizar) hoje$/.test(norm(question));
}

export function resumoRadar(data: Radar): string {
  const dia = data.local_date.split("-").reverse().join("/");
  const total = data.vencidos + data.hoje + data.sem_contato;
  const valores = [
    { nome: radarReasons.vencido, valor: data.vencidos },
    { nome: radarReasons.hoje, valor: data.hoje },
    { nome: radarReasons.sem_contato, valor: data.sem_contato },
  ];
  const chart = total ? "\n\n```grafico\n" + JSON.stringify({
    tipo: "barra", titulo: "Motivos de prioridade", unidade: "qtd", dados: valores,
  }) + "\n```" : "";
  const conclusao = data.vencidos > 0 ? "Comece pelas próximas ações vencidas." :
    data.hoje > 0 ? "Confira as próximas ações previstas para hoje." :
    data.sem_contato > 0 ? "Revise os leads sem contato nem próxima ação no CRM." :
    "Neste recorte autorizado, nenhum lead entrou nas três filas.";
  return [
    `**Radar de Atendimento · ${dia} (Brasília)**\n${total} de ${data.total_abertos} leads abertos visíveis nos funis do piloto precisam de revisão.`,
    `Vencidas: ${data.vencidos} · Hoje: ${data.hoje} · Sem contato nem ação registrados: ${data.sem_contato}.` + chart,
    `**Próxima ação:** ${conclusao} Ausência de registro não prova falta de atendimento.`,
    `**Fontes:** ${data.fontes.join(", ")}. Funis com leads visíveis: ${data.funis.join(", ") || "nenhum neste recorte"}.`,
  ].join("\n\n");
}
