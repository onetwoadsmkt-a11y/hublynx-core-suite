import { useState } from "react";
import { ArrowUpRight, BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import { linkAjuda, type AjudaAchado } from "./ajuda";

/** Guias da Central de ajuda dentro do chat: o primeiro aberto com os passos, os outros recolhidos. */
export function AjudaCoreAI({ achados }: { achados: AjudaAchado[] }) {
  const [aberto, setAberto] = useState(0);
  return (
    <div className="mt-2 space-y-2">
      {achados.map((a, i) => {
        const exp = aberto === i;
        return (
          <div key={a.temaId + a.artigo.id} className="rounded-xl border border-slate-200 bg-white">
            <button type="button" onClick={() => setAberto(exp ? -1 : i)} aria-expanded={exp}
              className="flex w-full items-start gap-2 px-3 py-2 text-left">
              <BookOpen size={15} className="mt-0.5 shrink-0 text-emerald-700" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-[#00594d]">{a.artigo.title}</span>
                <span className="block text-[11px] text-slate-500">{a.tema} · {a.artigo.steps.length} passos</span>
              </span>
              {exp ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
            </button>
            {exp && (
              <div className="border-t border-slate-100 px-3 pb-3 pt-2 text-[13px]">
                <p className="mb-2 text-slate-600">{a.artigo.summary}</p>
                <ol className="space-y-1.5">
                  {a.artigo.steps.map((s, k) => (
                    <li key={k} className="flex gap-2">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#00594d] text-[10px] font-bold text-white">{k + 1}</span>
                      <span><strong>{s.title}.</strong> {s.text}</span>
                    </li>
                  ))}
                </ol>
                {!!a.artigo.tips?.length && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[12px] text-slate-600">
                    {a.artigo.tips.map((t, k) => <li key={k}>{t}</li>)}
                  </ul>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  {a.artigo.path && (
                    <a href={a.artigo.path} className="flex items-center gap-1 rounded-md bg-[#00594d] px-2 py-1 text-[11px] font-semibold text-white">
                      Abrir esta tela <ArrowUpRight size={12} />
                    </a>
                  )}
                  <a href={linkAjuda(a.temaId, a.artigo.id)} className="flex items-center gap-1 rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-800">
                    Ver na Central de ajuda <ArrowUpRight size={12} />
                  </a>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
