import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";

export type Avaliacao = { pergunta: string; resposta: string; modulo?: string | null; util: boolean; comentario?: string };

/** 👍/👎 em cada resposta do Core AI; no 👎 pergunta o que a pessoa esperava (opcional). */
export function AvaliarResposta({ enviar, base }: { enviar: (a: Avaliacao) => Promise<void>; base: Omit<Avaliacao, "util" | "comentario"> }) {
  const [estado, setEstado] = useState<"" | "bom" | "ruim" | "comentando" | "enviado" | "erro">("");
  const [texto, setTexto] = useState("");
  const mandar = async (util: boolean, comentario?: string) => {
    try {
      await enviar({ ...base, util, comentario });
      setEstado(util ? "bom" : "enviado");
    } catch {
      setEstado("erro");
    }
  };
  if (estado === "bom" || estado === "enviado")
    return <p className="mt-2 text-[11px] text-slate-500">{estado === "bom" ? "Obrigado! 👍" : "Obrigado — vamos usar isso para melhorar o Core AI."}</p>;
  return (
    <div className="mt-2 text-[11px] text-slate-500">
      {estado !== "comentando" ? (
        <div className="flex items-center gap-1">
          <span>Esta resposta ajudou?</span>
          <button type="button" aria-label="Resposta útil" title="Útil" onClick={() => void mandar(true)}
            className="rounded-md p-1 hover:bg-emerald-50 hover:text-emerald-700"><ThumbsUp size={14} /></button>
          <button type="button" aria-label="Resposta não ajudou" title="Não ajudou" onClick={() => setEstado("comentando")}
            className="rounded-md p-1 hover:bg-red-50 hover:text-red-700"><ThumbsDown size={14} /></button>
          {estado === "erro" && <span className="text-red-700">Não foi possível registrar.</span>}
        </div>
      ) : (
        <form className="flex flex-wrap items-center gap-1" onSubmit={(e) => { e.preventDefault(); void mandar(false, texto.trim() || undefined); }}>
          <input autoFocus maxLength={1000} value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="O que você esperava? (opcional)" className="min-w-0 flex-1 rounded-md border border-slate-200 px-2 py-1 text-[12px] text-slate-800" />
          <button type="submit" className="rounded-md bg-[#00594d] px-2 py-1 font-semibold text-white">Enviar</button>
        </form>
      )}
    </div>
  );
}
