import { cleanChat, context } from "./engine.ts";

export const MEMORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MEMORY_MAX_TURNS = 5;
type Turn = { question: string; answer: string };

export function memoryTurns(saved: unknown, incoming: unknown): Turn[] {
  const recent = context(incoming);
  if (recent.length) return recent;
  return context(saved).slice(-MEMORY_MAX_TURNS);
}

export function appendMemory(previous: unknown, question: string, answer: string): Turn[] {
  const trim = (value: string) => cleanChat(value.replace(/```grafico[\s\S]*?```/gi, "[gráfico omitido]"), 700);
  const bounded = [...context(previous), { question, answer }].slice(-MEMORY_MAX_TURNS)
    .map((turn) => ({ question: trim(turn.question), answer: trim(turn.answer) }))
    .filter((turn) => turn.question && turn.answer);
  // Limit actual bytes as the database also checks UTF-8 length.
  while (bounded.length && new TextEncoder().encode(JSON.stringify(bounded)).length > 12000) bounded.shift();
  return bounded;
}
