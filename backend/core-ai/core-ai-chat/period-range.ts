// Explicit closed-month wording wins over the rolling period defaults.
export function asksForClosedMonth(question: string): boolean {
  const plain = question.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /\b(?:ultimo mes|mes passado|mes anterior|ultimo mes fechado)\b/.test(plain)
    && !/\b(?:ultimos?\s+\d+\s+(?:dias?|mes(?:es)?)|compare|comparar|versus)\b/.test(plain);
}
