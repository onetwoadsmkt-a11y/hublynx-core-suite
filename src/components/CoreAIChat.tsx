import "@/components/core-ai.css";
import { useEffect, useId, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Sparkles, X, Send } from "lucide-react";
import { coreAiErrorMessage } from "@/lib/ai/ai-error";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useCoreAI } from "@/hooks/useCoreAI";
import { useServerFn } from "@tanstack/react-start";
import { reserveCoreAi, refundCoreAi } from "@/lib/ai/core-ai.functions";
export function CoreAIChat() {
  const { activeOrganizationId } = useWorkspace();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const enabled = useCoreAI();
  if (!enabled || !activeOrganizationId) return null;
  return <Chat key={activeOrganizationId + path} org={activeOrganizationId} />;
}
type Lead = {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  stage: string | null;
};
const detail = (lead: Lead) =>
  [
    [lead.city, lead.state].filter(Boolean).join(" / "),
    lead.stage,
    "#" + lead.id.slice(0, 6),
  ]
    .filter(Boolean)
    .join(" · ");

function Chat({ org }: { org: string }) {
  const reserveFn = useServerFn(reserveCoreAi);
  const refundFn = useServerFn(refundCoreAi);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Lead | null>(null);
  const [matches, setMatches] = useState<Lead[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const show = open && expanded && !selected && name.trim().length >= 2;

  useEffect(() => {
    if (!show) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await (supabase as any)
          .rpc("core_ai_search_leads", {
            search_name: name.trim(),
          })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        setMatches(data ?? []);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [name, show, org]);

  useEffect(() => {
    if (show && active >= 0)
      document
        .getElementById(listId + "-" + active)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, show, listId]);

  function edit(value: string) {
    setName(value);
    setSelected(null);
    setAnswer("");
    setError("");
    setMatches([]);
    setActive(-1);
    setFailed(false);
    setSearching(true);
    setExpanded(true);
  }
  function choose(lead: Lead) {
    setSelected(lead);
    setName(lead.name);
    setExpanded(false);
    setMatches([]);
    setActive(-1);
    setError("");
    setAnswer("");
    textarea.current?.focus();
  }
  async function submit() {
    if (!selected || busy || !question.trim()) return;
    setBusy(true);
    setAnswer("");
    setError("");
    let ticket: string | null = null;
    try {
      try {
        ticket = (await reserveFn({ data: { organizationId: org, feature: "pergunta_lead" } })).id;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Core AI indisponível.");
        return;
      }
      const { data, error } = await supabase.functions.invoke("analyze-lead", {
        body: {
          lead_id: selected.id,
          question: question.trim().slice(0, 1000),
        },
      });
      if (error) throw new Error(await coreAiErrorMessage(error));
      if (!data?.analysis) throw new Error("Resposta inválida do Gemini.");
      setAnswer(data.analysis);
    } catch (e) {
      if (ticket) await refundFn({ data: { id: ticket } }).catch(() => {});
      setError(e instanceof Error && e.message ? e.message : "Não foi possível analisar este lead. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fixed bottom-20 right-4 z-50 md:bottom-6 md:right-6">
      {open && (
        <section
          aria-label="Assistente Core AI"
          className="mb-3 flex max-h-[min(70dvh,calc(100dvh-165px))] w-[min(380px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border border-[#DCE6EF] bg-[#F8FAFC] text-[#071A3D] shadow-2xl"
        >
          <header className="flex items-center gap-3 core-ai-wave p-4 text-white">
            <Sparkles className="text-[#35F5B0]" />
            <div className="flex-1 font-bold">
              Core AI<p className="text-xs font-normal">Assistente comercial</p>
            </div>
            <button
              className="rounded-full bg-black/30 p-1"
              aria-label="Fechar assistente"
              onClick={() => {
                setOpen(false);
                setExpanded(false);
              }}
            >
              <X />
            </button>
          </header>
          <div className="space-y-3 overflow-y-auto p-4">
            <div
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setExpanded(false);
              }}
            >
              <label
                htmlFor={listId + "-name"}
                className="block text-sm font-semibold"
              >
                Nome do lead
              </label>
              <div className="relative mt-1">
                <input
                  ref={input}
                  id={listId + "-name"}
                  role="combobox"
                  autoComplete="off"
                  aria-autocomplete="list"
                  aria-expanded={show && matches.length > 0}
                  aria-controls={show && matches.length ? listId : undefined}
                  aria-activedescendant={
                    show && active >= 0 ? listId + "-" + active : undefined
                  }
                  className="w-full rounded-lg border bg-white py-2 pl-3 pr-10 text-base focus:border-emerald-600"
                  value={name}
                  disabled={busy}
                  maxLength={100}
                  placeholder="Digite pelo menos 2 letras"
                  onFocus={(e) => {
                    if (selected) e.currentTarget.select();
                    else if (!expanded) edit(name);
                  }}
                  onChange={(e) => edit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Escape") {
                      setExpanded(false);
                      setActive(-1);
                      return;
                    }
                    if (e.key === "ArrowDown" && !expanded && !selected) {
                      edit(name);
                      return;
                    }
                    if (!show || !matches.length) return;
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      setActive((i) =>
                        e.key === "ArrowDown"
                          ? (i + 1) % matches.length
                          : i <= 0
                            ? matches.length - 1
                            : i - 1,
                      );
                    } else if (
                      e.key === "Enter" &&
                      (active >= 0 || matches.length === 1)
                    ) {
                      e.preventDefault();
                      choose(matches[Math.max(0, active)]);
                    }
                  }}
                />
                {name && (
                  <button
                    type="button"
                    aria-label="Limpar lead"
                    disabled={busy}
                    className="absolute inset-y-0 right-0 px-3 text-slate-500"
                    onClick={() => {
                      edit("");
                      input.current?.focus();
                    }}
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
              {selected && (
                <div className="mt-1 text-xs font-medium text-emerald-800">
                  Selecionado · {detail(selected)}
                </div>
              )}
              {show && (
                <div className="mt-1 rounded-lg border bg-white text-sm shadow-sm">
                  <div
                    role="status"
                    className="px-3 py-2 text-xs text-slate-600"
                  >
                    {searching
                      ? "Buscando leads…"
                      : failed
                        ? "Não foi possível buscar. Tente novamente."
                        : matches.length
                          ? "Selecione o lead para perguntar."
                          : "Nenhum lead encontrado nos funis disponíveis."}
                  </div>
                  {matches.length > 0 && (
                    <ul
                      id={listId}
                      role="listbox"
                      aria-label="Sugestões de leads"
                      className="max-h-[min(220px,30dvh)] overflow-y-auto overscroll-contain"
                    >
                      {matches.map((lead, i) => (
                        <li
                          key={lead.id}
                          id={listId + "-" + i}
                          role="option"
                          aria-selected={i === active}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => choose(lead)}
                          className={
                            "cursor-pointer break-words border-t px-3 py-2 hover:bg-emerald-50 " +
                            (active === i ? "bg-emerald-100" : "")
                          }
                        >
                          <div className="font-semibold">{lead.name}</div>
                          <div className="text-xs text-slate-600">
                            {detail(lead)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              className="space-y-2"
            >
              <textarea
                ref={textarea}
                disabled={busy}
                aria-label="Pergunta"
                className="w-full rounded-lg border bg-white p-3 text-sm"
                rows={3}
                maxLength={1000}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Qual a melhor abordagem para este lead?"
              />
              <button
                disabled={busy || !selected || !question.trim()}
                className="flex w-full items-center justify-center gap-2 core-ai-wave rounded-xl p-3 font-semibold disabled:opacity-50"
              >
                <Send size={16} />
                {busy ? "Analisando..." : "Perguntar à Core AI"}
              </button>
            </form>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            {answer && (
              <article className="space-y-2 rounded-xl border-l-4 border-[#00D084] bg-white p-3 text-sm leading-relaxed">
                {answer.split(/(\*\*[^*]+\*\*)/).map((p, i) =>
                  p.startsWith("**") && p.endsWith("**") ? (
                    <strong key={i}>{p.slice(2, -2)}</strong>
                  ) : (
                    <span key={i} className="whitespace-pre-wrap">
                      {p}
                    </span>
                  ),
                )}
              </article>
            )}
          </div>
        </section>
      )}
      <button
        aria-expanded={open}
        aria-label={open ? "Fechar Core AI" : "Abrir Core AI"}
        onClick={() => {
          setOpen(!open);
          setExpanded(false);
        }}
        className="core-ai-wave ml-auto flex h-14 w-14 items-center justify-center rounded-full ring-1 ring-emerald-300/50"
      >
        {open ? <X /> : <Sparkles className="text-[#45ffbd]" size={28} />}
      </button>
    </div>
  );
}
