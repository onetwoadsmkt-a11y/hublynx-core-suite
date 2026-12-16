import { references } from "./leadLookup";
import "./core-ai.css";
import { lazy, Suspense, useEffect, useState, useRef, useId } from "react";
import {
  Sparkles,
  X,
  Send,
  Maximize2,
  Minimize2,
  Plus,
  ArrowUpRight,
  FileDown,
} from "lucide-react";
import { partesDaResposta } from "./core-ai/grafico";
import { combinar, continuaLista, filtrosDaPergunta, pedeLista, resumoLista, type Catalogo, type FiltrosLista, type LeadLinha } from "./core-ai/lista";
import { ListaLeads } from "./core-ai/ListaLeads";
import { pedeAjuda, type AjudaAchado } from "./core-ai/ajuda";
import { AjudaCoreAI } from "./core-ai/AjudaCoreAI";
import { pedeOperacao, type PedidoOperacao, type ProjetoLinha, type TarefaLinha } from "./core-ai/operacao";
import { ListaProjetos, ListaTarefas } from "./core-ai/ListaOperacao";
// gráficos (recharts) e PDF (jspdf) só carregam quando usados: o chat está em todas as telas
const GraficoCoreAI = lazy(() => import("./core-ai/GraficoCoreAI").then((m) => ({ default: m.GraficoCoreAI })));

// Resposta com **negrito** e gráficos (bloco ```grafico {json}```), igual ao Core AI do SafeLog
function RespostaCoreAI({ texto, turno }: { texto: string; turno: number }) {
  let g = 0;
  return (
    <>
      {partesDaResposta(texto).map((p, j) =>
        p.tipo === "grafico" ? (
          <Suspense key={j} fallback={<div className="my-2 h-[230px] rounded-xl border border-slate-200 bg-white" />}>
            <GraficoCoreAI g={p.grafico} id={turno + "-" + g++} />
          </Suspense>
        ) : (
          <div key={j} className="whitespace-pre-wrap">
            {p.texto.split(/(\*\*[^*]+\*\*)/).map((v, k) =>
              k % 2 ? <strong key={k}>{v.slice(2, -2)}</strong> : v,
            )}
          </div>
        ),
      )}
    </>
  );
}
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
type Entry = Turn & { lead?: Lead | null; second?: Lead; lista?: { filtros: FiltrosLista; linhas: LeadLinha[] }; ajuda?: AjudaAchado[]; projetos?: ProjetoLinha[]; tarefas?: TarefaLinha[] };
type Choice = {
  message: string;
  terms: string[];
  found: Lead[];
  options: Lead[];
};
export type Turn = { question: string; answer: string };
export type RequestChat = {
  mode: "unified";
  lead_id?: string;
  compare_id?: string;
  question: string;
  turns: Turn[];
};
type Adapter = {
  ask: (request: RequestChat) => Promise<string>;
  search: (term: string, signal: AbortSignal) => Promise<Lead[]>;
  /** listas de leads montadas pelo Core (sem IA) */
  listar?: (filtros: FiltrosLista) => Promise<LeadLinha[]>;
  catalogo?: () => Promise<Catalogo>;
  /** guias da Central de ajuda para dúvidas de uso (sem IA) */
  ajuda?: (pergunta: string) => Promise<AjudaAchado[]>;
  /** listas de projetos e tarefas (sem IA) */
  operacao?: (pedido: PedidoOperacao) => Promise<{ texto: string; projetos?: ProjetoLinha[]; tarefas?: TarefaLinha[] }>;
  subtitle?: string;
};
export function CoreAIWindow({
  ask,
  search,
  listar,
  catalogo,
  ajuda,
  operacao,
  subtitle = "Assistente comercial",
}: Adapter) {
  const catalogoCache = useRef<Catalogo | null>(null);
  const [large, setLarge] = useState(false);
  const [turns, setTurns] = useState<Entry[]>([]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [pair, setPair] = useState<Lead>();
  const [looking, setLooking] = useState(false);
  const [pending, setPending] = useState("");
  const [exportando, setExportando] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  async function exportar(indices?: number[]) {
    setExportando(true);
    try {
      const { exportarCoreAIPdf } = await import("./core-ai/exportarPdf");
      await exportarCoreAIPdf(turns, scroll.current, indices);
    } finally {
      setExportando(false);
    }
  }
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
  const show = open && expanded && !selected && name.trim().length >= 2;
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
    setPair(undefined);
    setChoice(null);
    setError("");
    setMatches([]);
    setActive(-1);
    setFailed(false);
    setSearching(true);
    setExpanded(true);
  }
  function choose(lead: Lead) {
    setSelected(lead);
    setPair(undefined);
    setChoice(null);
    setName(lead.name);
    setExpanded(false);
    setMatches([]);
    setActive(-1);
    setError("");
    requestAnimationFrame(() => textarea.current?.focus());
  }
  const ready = !choice && (!!selected || !name.trim());
  useEffect(() => {
    if (!open || !scroll.current || !(turns.length || pending || error || choice)) return;
    // lista longa: mostra o começo da resposta (resumo + primeiros leads), não o fim da lista
    const ultimo = turns[turns.length - 1];
    if (!pending && !error && !choice && (ultimo?.lista?.linhas.length || ultimo?.ajuda?.length || ultimo?.projetos?.length || ultimo?.tarefas?.length)) {
      const el = scroll.current.querySelector<HTMLElement>(`[data-turno="${turns.length - 1}"]`);
      if (el) {
        scroll.current.scrollTop = el.offsetTop - scroll.current.offsetTop - 8;
        return;
      }
    }
    scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, pending, turns.length, error, choice]);
  function close() {
    setOpen(false);
    setExpanded(false);
    trigger.current?.focus();
  }
  async function submit(
    value = question,
    resolved: Lead[] = [],
    refs?: string[],
  ) {
    const message = value.trim();
    if (busy || !message || (!ready && !refs)) return;
    // lista de projetos ou de tarefas: o próprio Core busca (sem IA)
    const pedidoOp = operacao && !refs ? pedeOperacao(message) : null;
    if (operacao && pedidoOp) {
      setBusy(true);
      setPending(message);
      setLooking(true);
      setError("");
      setQuestion("");
      try {
        const r = await operacao(pedidoOp);
        setTurns((prev) => [...prev, { question: message, answer: r.texto, projetos: r.projetos, tarefas: r.tarefas }].slice(-30));
      } catch (e) {
        setQuestion(message);
        setError(e instanceof Error && e.message ? e.message : "Não foi possível buscar. Tente novamente.");
      } finally {
        setLooking(false);
        setPending("");
        setBusy(false);
        requestAnimationFrame(() => textarea.current?.focus());
      }
      return;
    }
    // dúvida de uso ("como faço…"): responde com a Central de ajuda, sem IA
    if (ajuda && !refs && pedeAjuda(message)) {
      setBusy(true);
      setPending(message);
      setError("");
      setQuestion("");
      let achados: AjudaAchado[] = [];
      try {
        achados = await ajuda(message);
      } catch {
        achados = [];
      }
      if (achados.length) {
        const nomes = achados.map((a) => "“" + a.artigo.title + "”").join(", ");
        setTurns((prev) =>
          [...prev, { question: message, answer: `Na **Central de ajuda** encontrei: ${nomes}. O passo a passo está abaixo (não gasta análise do Core AI).`, ajuda: achados }].slice(-30),
        );
        setPending("");
        setBusy(false);
        requestAnimationFrame(() => textarea.current?.focus());
        return;
      }
      setPending("");
      setBusy(false);
      // sem guia parecido: segue para a IA responder
    }
    // lista de leads: o próprio Core busca no banco (nomes e contatos não vão para a IA)
    const ultimaLista = [...turns].reverse().find((t) => t.lista)?.lista;
    if (listar && !refs && (pedeLista(message) || (ultimaLista && continuaLista(message)))) {
      setBusy(true);
      setPending(message);
      setLooking(true);
      setError("");
      setQuestion("");
      try {
        if (!catalogoCache.current && catalogo) catalogoCache.current = await catalogo().catch(() => []);
        const novos = filtrosDaPergunta(message, catalogoCache.current ?? []);
        const filtros = combinar(ultimaLista?.filtros, novos, !!ultimaLista && continuaLista(message));
        const linhas = await listar(filtros);
        setTurns((prev) =>
          [...prev, { question: message, answer: resumoLista(filtros, linhas), lista: { filtros, linhas } }].slice(-30),
        );
      } catch (e) {
        setQuestion(message);
        setError(e instanceof Error && e.message ? e.message : "Não foi possível buscar os leads. Tente novamente.");
      } finally {
        setLooking(false);
        setPending("");
        setBusy(false);
        requestAnimationFrame(() => textarea.current?.focus());
      }
      return;
    }
    const terms = refs ?? references(message);
    setBusy(true);
    setChoice(null);
    setPending(message);
    setError("");
    setQuestion("");
    try {
      const found = [...resolved];
      setLooking(terms.length > found.length);
      for (let i = found.length; i < terms.length; i++) {
        const options = await search(terms[i], new AbortController().signal);
        if (!options.length) {
          setQuestion(message);
          setError(
            "Nenhum lead encontrado para “" +
              terms[i] +
              "”. Confira o nome, telefone ou e-mail e tente novamente.",
          );
          return;
        }
        if (options.length > 1) {
          setChoice({ message, terms, found, options });
          return;
        }
        found.push(options[0]);
      }
      if (found.length === 2 && found[0].id === found[1].id) {
        setQuestion(message);
        setError("Escolha dois leads diferentes para comparar.");
        return;
      }
      const target = found[0] ?? selected;
      const second = terms.length ? found[1] : pair;
      if (target && terms.length) {
        choose(target);
        setPair(second);
      }
      setLooking(false);
      const answer = await ask({
        mode: "unified",
        lead_id: target?.id,
        compare_id: second?.id,
        question: message,
        turns: turns
          .filter(
            (t) =>
              !t.lead ||
              (t.lead.id === target?.id && t.second?.id === second?.id),
          )
          .slice(-6)
          .map(({ question, answer }) => ({ question, answer })),
      });
      if (!answer?.trim()) throw new Error("Resposta vazia. Tente novamente.");
      setTurns((prev) =>
        [...prev, { question: message, answer, lead: target, second }].slice(
          -30,
        ),
      );
    } catch (e) {
      setQuestion(message);
      setError(
        e instanceof Error ? e.message : "Falha ao responder. Tente novamente.",
      );
    } finally {
      setLooking(false);
      setPending("");
      setBusy(false);
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) textarea.current?.focus();
      });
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
                setTurns([]);
                edit("");
                setExpanded(false);
                setQuestion("");
                requestAnimationFrame(() => textarea.current?.focus());
              }}
            >
              <Plus size={19} />
            </button>
            <button
              type="button"
              title="Exportar conversa em PDF"
              aria-label="Exportar conversa em PDF"
              disabled={busy || exportando || !turns.some((t) => t.answer)}
              className="disabled:opacity-40"
              onClick={() => exportar()}
            >
              <FileDown size={18} />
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
                Buscar lead{" "}
                <span className="font-normal text-slate-500">(opcional)</span>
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
                  disabled={busy || !!choice}
                  maxLength={254}
                  placeholder="Nome, telefone ou e-mail"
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
                    disabled={busy || !!choice}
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
                  {pair ? (
                    <>
                      Comparando com {pair.name}{" "}
                      <button
                        type="button"
                        disabled={busy}
                        className="underline"
                        onClick={() => setPair(undefined)}
                      >
                        Encerrar comparação
                      </button>
                    </>
                  ) : (
                    <>Selecionado · {detail(selected)}</>
                  )}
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
          <div
            ref={scroll}
            role="log"
            aria-label="Mensagens"
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-relaxed [overflow-wrap:anywhere]"
          >
            {!turns.length && !pending && !choice && (
              <div className="mx-auto max-w-md pt-2">
                <Sparkles size={25} className="mb-3 text-emerald-700" />
                <h3 className="text-lg font-bold">
                  {selected ? selected.name : "Como posso ajudar?"}
                </h3>
                <p className="mb-4 mt-1 text-sm text-slate-600">
                  {selected
                    ? "Pergunte sobre este lead, o Kanban ou sua estratégia comercial."
                    : "Analise qualquer parte do Core (Dashboard, Pipeline, Projetos, Tarefas, Agenda), peça listas de leads, analise um lead pelo nome ou tire dúvidas de uso (“como faço…”)."}
                </p>
                {[
                  selected
                    ? "Qual é o próximo passo para este lead?"
                    : "Busque o lead ",
                  ...(selected ? [] : ["Faça uma varredura geral do comercial", "Quais projetos estão em andamento?", "Quais tarefas estão atrasadas?"]),
                  ...(listar ? ["Quais são os leads mais quentes?"] : []),
                  ...(ajuda ? ["Como faço para exportar os leads do pipeline?"] : []),
                ].map((h) => (
                  <button
                    type="button"
                    key={h}
                    className="mb-2 flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left font-medium text-emerald-900 hover:border-emerald-500"
                    onClick={() => {
                      setQuestion(h);
                      textarea.current?.focus();
                    }}
                  >
                    {h}
                    <ArrowUpRight size={16} className="shrink-0" />
                  </button>
                ))}
              </div>
            )}
            {[
              ...turns,
              ...(pending
                ? [
                    {
                      question: pending,
                      answer: "",
                      lead: looking ? null : selected,
                      second: looking ? undefined : pair,
                    },
                  ]
                : []),
            ].map((t, i) => (
              <div key={i} data-turno={i} className="space-y-3">
                <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#00594d] px-4 py-2.5 text-white">
                  {t.lead && (
                    <span className="block text-xs font-semibold text-emerald-100">
                      {t.lead.name}
                      {t.second ? " × " + t.second.name : ""}
                    </span>
                  )}
                  {t.question}
                </p>
                <div className="mr-auto w-fit max-w-[96%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm">
                  <div className="mb-1 flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <Sparkles size={14} />
                    Core AI
                    {t.answer && i < turns.length && (
                      <button
                        type="button"
                        title="Exportar esta resposta em PDF"
                        disabled={exportando}
                        onClick={() => exportar([i])}
                        className="ml-auto flex items-center gap-1 rounded-md border border-emerald-200 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
                      >
                        <FileDown size={12} /> PDF
                      </button>
                    )}
                  </div>
                  {t.answer ? (
                    <>
                      <RespostaCoreAI texto={t.answer} turno={i} />
                      {"ajuda" in t && t.ajuda && <AjudaCoreAI achados={t.ajuda} />}
                      {"projetos" in t && t.projetos && <ListaProjetos linhas={t.projetos} />}
                      {"tarefas" in t && t.tarefas && <ListaTarefas linhas={t.tarefas} />}
                      {"lista" in t && t.lista && (
                        <ListaLeads
                          linhas={t.lista.linhas}
                          onAnalisar={(l) =>
                            choose({ id: l.id, name: l.nome, city: l.cidade, state: l.estado, stage: l.etapa })
                          }
                        />
                      )}
                    </>
                  ) : (
                    <div>{looking ? "Buscando no CRM…" : "Analisando…"}</div>
                  )}
                </div>
              </div>
            ))}
            {choice && (
              <div className="space-y-2">
                <p className="ml-auto w-fit max-w-[88%] rounded-2xl bg-[#00594d] px-4 py-2 text-white">
                  {choice.message}
                </p>
                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <strong>Qual lead você quis dizer?</strong>
                  <div className="my-2 max-h-40 overflow-y-auto">
                    {choice.options.map((l) => (
                      <button
                        type="button"
                        key={l.id}
                        className="block w-full rounded-lg p-2 text-left hover:bg-emerald-50"
                        onClick={() =>
                          void submit(
                            choice.message,
                            [...choice.found, l],
                            choice.terms,
                          )
                        }
                      >
                        <b>{l.name}</b>
                        <span className="block text-xs text-slate-600">
                          {detail(l)}
                        </span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="font-medium text-emerald-800 underline"
                    onClick={() => {
                      setQuestion(choice.message);
                      setChoice(null);
                      requestAnimationFrame(() => textarea.current?.focus());
                    }}
                  >
                    Editar pergunta
                  </button>
                </div>
              </div>
            )}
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
                  choice
                    ? "Escolha um resultado acima…"
                    : !ready
                      ? "Selecione um lead ou limpe a busca…"
                      : "Digite sua mensagem…"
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
              Lê toda a base do Core · Histórico nesta sessão
            </p>
          </form>
        </section>
      )}
    </div>
  );
}
