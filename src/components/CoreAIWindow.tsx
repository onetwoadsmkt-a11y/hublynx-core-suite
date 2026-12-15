import "./core-ai.css";
import { useEffect, useState, useRef, useId } from "react";
import {
  Sparkles,
  X,
  Send,
  Maximize2,
  Minimize2,
  Plus,
  ArrowUpRight,
} from "lucide-react";
export type Lead = {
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

export type Mode = "free" | "lead" | "kanban";
export type Turn = { question: string; answer: string };
export type RequestChat = {
  mode: Mode;
  lead_id?: string;
  question: string;
  turns: Turn[];
};
type Adapter = {
  ask: (request: RequestChat) => Promise<string>;
  search: (term: string, signal: AbortSignal) => Promise<Lead[]>;
  labels?: Record<Mode, string>;
  hints?: Record<Mode, string[]>;
  subtitle?: string;
  entity?: string;
};
const defaults = {
  free: [
    "Como responder a uma objeção de preço?",
    "Prepare um roteiro de qualificação.",
  ],
  lead: ["Qual é o próximo passo?", "Quais dúvidas ainda preciso esclarecer?"],
  kanban: [
    "Onde há mais ações vencidas?",
    "Quais etapas têm leads há 7 dias ou mais?",
  ],
};
export function CoreAIWindow({
  ask,
  search,
  labels = { free: "Livre", lead: "Lead", kanban: "Kanban" },
  hints = defaults,
  subtitle = "Assistente comercial",
  entity = "lead",
}: Adapter) {
  const [mode, setMode] = useState<Mode>("free");
  const [large, setLarge] = useState(false);
  const [threads, setThreads] = useState<Record<string, Turn[]>>({});
  const [pending, setPending] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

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
  const show =
    open && mode === "lead" && expanded && !selected && name.trim().length >= 2;

  useEffect(() => {
    if (!show) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await search(name.trim(), controller.signal);
        if (controller.signal.aborted) return;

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
  }, [name, show, search]);

  useEffect(() => {
    if (show && active >= 0)
      document
        .getElementById(listId + "-" + active)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, show, listId]);

  function edit(value: string) {
    setName(value);
    setSelected(null);
    setQuestion("");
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
    setQuestion("");
    requestAnimationFrame(() => textarea.current?.focus());
  }

  const topic = mode === "lead" ? "lead:" + selected?.id : mode;
  const turns = threads[topic] ?? [];
  const ready = mode !== "lead" || !!selected;
  useEffect(() => {
    if (open && scroll.current)
      scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, topic, pending, turns.length, error]);
  function close() {
    setOpen(false);
    setExpanded(false);
    trigger.current?.focus();
  }
  function switchMode(m: Mode) {
    setMode(m);
    setExpanded(false);
    setQuestion("");
    setError("");
    requestAnimationFrame(() => {
      if (m === "lead" && !selected) input.current?.focus();
      else textarea.current?.focus();
    });
  }
  async function submit(value = question) {
    const message = value.trim();
    if (!ready || busy || !message) return;
    setBusy(true);
    setPending(message);
    setError("");
    setQuestion("");
    try {
      const answer = await ask({
        mode,
        lead_id: mode === "lead" ? selected?.id : undefined,
        question: message,
        turns: turns.slice(-6),
      });
      if (!answer?.trim()) throw new Error("Resposta vazia. Tente novamente.");
      setThreads((prev) => ({
        ...prev,
        [topic]: [...turns, { question: message, answer }].slice(-30),
      }));
    } catch (e) {
      setQuestion(message);
      setError(
        e instanceof Error ? e.message : "Falha ao responder. Tente novamente.",
      );
    } finally {
      setPending("");
      setBusy(false);
      requestAnimationFrame(() => textarea.current?.focus());
    }
  }
  return (
    <div className="fixed bottom-20 right-4 z-50 md:bottom-6 md:right-6">
      <button
        ref={trigger}
        type="button"
        hidden={open}
        className={
          "core-ai-wave h-14 w-14 items-center justify-center rounded-full " +
          (open ? "hidden" : "flex")
        }
        aria-label="Abrir Core AI"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => textarea.current?.focus());
        }}
      >
        <Sparkles size={28} className="text-[#45ffbd]" />
      </button>
      {open && (
        <section
          role="dialog"
          aria-label="Assistente Core AI"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.nativeEvent.isComposing) close();
          }}
          className={
            "core-chat fixed flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-[#f5f8f8] text-[#102a34] shadow-2xl " +
            (large ? "core-chat-large" : "")
          }
        >
          <header className="core-ai-wave flex shrink-0 items-center gap-2 px-4 py-3">
            <Sparkles className="text-[#40fcb6]" />
            <div className="min-w-0 flex-1">
              <strong className="block text-lg">Core AI</strong>
              <p className="truncate text-xs text-emerald-100">{subtitle}</p>
            </div>
            <button
              type="button"
              title="Nova conversa"
              aria-label="Nova conversa"
              disabled={busy}
              onClick={() => {
                setThreads((prev) => ({ ...prev, [topic]: [] }));
                switchMode(mode);
              }}
            >
              <Plus size={19} />
            </button>
            <button
              type="button"
              className="hidden sm:flex"
              aria-label={large ? "Reduzir" : "Ampliar"}
              onClick={() => setLarge(!large)}
            >
              {large ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
            <button
              type="button"
              aria-label="Fechar assistente"
              onClick={close}
            >
              <X size={20} />
            </button>
          </header>
          <div className="relative shrink-0 border-b border-slate-200 bg-white px-3 py-2.5">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#eef3f2] p-1">
              {(["free", "lead", "kanban"] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  aria-pressed={mode === m}
                  disabled={busy}
                  onClick={() => {
                    if (m !== mode) switchMode(m);
                  }}
                  className={
                    "rounded-lg py-2 text-sm font-semibold " +
                    (m === mode
                      ? "bg-[#00594d] text-white shadow-sm"
                      : "text-slate-600 hover:bg-white")
                  }
                >
                  {labels[m]}
                </button>
              ))}
            </div>
            {mode === "lead" && (
              <div className="mt-2">
                {" "}
                <div
                  onBlur={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null)
                    )
                      setExpanded(false);
                  }}
                >
                  <label
                    htmlFor={listId + "-name"}
                    className="block text-sm font-semibold"
                  >
                    Buscar {entity}
                  </label>
                  <div className="relative mt-1">
                    <input
                      ref={input}
                      id={listId + "-name"}
                      role="combobox"
                      autoComplete="off"
                      aria-autocomplete="list"
                      aria-expanded={show && matches.length > 0}
                      aria-controls={
                        show && matches.length ? listId : undefined
                      }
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
                          e.stopPropagation();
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
                    <div className="absolute inset-x-3 z-10 mt-1 rounded-lg border bg-white text-sm shadow-lg">
                      <div
                        role="status"
                        className="px-3 py-2 text-xs text-slate-600"
                      >
                        {searching
                          ? "Buscando leads…"
                          : failed
                            ? "Não foi possível buscar. Tente novamente."
                            : matches.length
                              ? "Selecione para conversar."
                              : "Nenhum resultado disponível."}
                      </div>
                      {matches.length > 0 && (
                        <ul
                          id={listId}
                          role="listbox"
                          aria-label="Sugestões de leads"
                          className="max-h-[min(190px,25dvh)] overflow-y-auto overscroll-contain"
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
              </div>
            )}
          </div>
          <div
            ref={scroll}
            role="log"
            aria-label="Mensagens"
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-relaxed [overflow-wrap:anywhere]"
          >
            {!turns.length && !pending && (
              <div className="mx-auto max-w-md pt-2">
                <Sparkles size={25} className="mb-3 text-emerald-700" />
                <h3 className="text-lg font-bold">
                  {mode === "free"
                    ? "Como posso ajudar?"
                    : mode === "lead"
                      ? selected?.name || "Escolha um registro"
                      : labels.kanban}
                </h3>
                <p className="mb-4 mt-1 text-sm text-slate-600">
                  {mode === "free"
                    ? "Converse sem selecionar um registro. Este modo não consulta dados internos."
                    : mode === "kanban"
                      ? "Resumo atualizado a cada pergunta, com os dados que você pode consultar."
                      : ready
                        ? "Faça perguntas sobre o histórico e os próximos passos."
                        : "Busque pelo nome para iniciar uma conversa."}
                </p>
                {ready &&
                  hints[mode].map((h) => (
                    <button
                      type="button"
                      key={h}
                      className="mb-2 flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left font-medium text-emerald-900 hover:border-emerald-500"
                      onClick={() => setQuestion(h)}
                    >
                      {h}
                      <ArrowUpRight size={16} className="shrink-0" />
                    </button>
                  ))}
              </div>
            )}
            {[
              ...turns,
              ...(pending ? [{ question: pending, answer: "" }] : []),
            ].map((t, i) => (
              <div key={i} className="space-y-3">
                <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#00594d] px-4 py-2.5 text-white">
                  {t.question}
                </p>
                <div className="mr-auto w-fit max-w-[96%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm">
                  <div className="mb-1 flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <Sparkles size={14} />
                    Core AI
                  </div>
                  <div className="whitespace-pre-wrap">
                    {t.answer
                      ? t.answer
                          .split(/(\*\*[^*]+\*\*)/)
                          .map((v, j) =>
                            j % 2 ? (
                              <strong key={j}>{v.slice(2, -2)}</strong>
                            ) : (
                              v
                            ),
                          )
                      : "Analisando…"}
                  </div>
                </div>
              </div>
            ))}
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
          </div>
          <form
            className="shrink-0 border-t border-slate-200 bg-white p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="flex items-end gap-2 rounded-2xl border border-slate-300 p-2 focus-within:border-emerald-600">
              <textarea
                ref={textarea}
                rows={2}
                maxLength={1600}
                aria-label="Mensagem"
                disabled={!ready || busy}
                className="min-w-0 flex-1 resize-none bg-transparent p-1 text-base outline-none sm:text-sm"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={
                  !ready ? "Selecione um registro…" : "Digite sua mensagem…"
                }
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void submit();
                  }
                }}
              />
              <button
                type="submit"
                aria-label="Enviar"
                disabled={!ready || busy || !question.trim()}
                className="core-ai-wave rounded-xl p-3 disabled:opacity-40"
              >
                <Send size={18} />
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-slate-500">
              Até 1.000 tokens por resposta · Histórico nesta sessão
            </p>
          </form>
        </section>
      )}
    </div>
  );
}
