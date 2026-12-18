// Server-only: executa as automações do Kanban.
// Roda com o cliente administrativo, sempre conferindo que automação e lead são da
// mesma empresa. Tudo o que acontece vai para a jornada do lead e para automation_runs.
import {
  hasDelivery, stageMessageAllowed, type EntrySource, conditionsMatch, describeTrigger, htmlToText, isHtmlBody, renderTemplate, runKey, sanitizeEmailHtml, taskDueISO, triggerFires,
  type Automation, type AutomationAction, type LeadFacts, type TriggerEvent,
} from "./rules";

type Db = any;
const MAX_DEPTH = 3;

async function admin(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

const ACTION_LABEL: Record<AutomationAction["type"], string> = {
  move_stage: "Mover para etapa",
  move_pipeline: "Enviar para outro pipeline",
  add_tag: "Adicionar tag",
  remove_tag: "Remover tag",
  set_temperature: "Mudar temperatura",
  send_whatsapp: "WhatsApp individual",
  send_email: "Enviar e-mail",
  create_task: "Criar tarefa",
  add_note: "Adicionar anotação",
};

async function leadFacts(db: Db, lead: any): Promise<LeadFacts> {
  const { data: tasks } = await db.from("lead_tasks").select("done, due_at").eq("lead_id", lead.id).eq("done", false);
  const now = Date.now();
  const open = (tasks ?? []) as { due_at: string | null }[];
  return {
    ...lead,
    tags: (lead.tags ?? []) as string[],
    openTasks: open.length,
    overdueTasks: open.filter((t) => t.due_at && new Date(t.due_at).getTime() < now).length,
  };
}

async function loadAutomations(db: Db, stageId: string): Promise<Automation[]> {
  const { data, error } = await db
    .from("pipeline_automations")
    .select("*")
    .eq("stage_id", stageId)
    .eq("active", true)
    .order("position");
  if (error) return []; // migração 22 ainda não aplicada
  return (data ?? []) as Automation[];
}

async function journey(db: Db, lead: any, title: string, description: string | null, meta: Record<string, unknown>) {
  await db.from("lead_events").insert({
    lead_id: lead.id,
    owner_id: lead.owner_id,
    actor_id: null,
    kind: "automation",
    title,
    description,
    meta,
    ...(lead.organization_id ? { organization_id: lead.organization_id } : {}),
  }).then(() => null, () => null);
}

/** Executa uma automação num lead (com trava contra repetição). */
async function execute(db: Db, a: Automation, leadRow: any, ev: TriggerEvent, depth: number, source: EntrySource = "indirect"): Promise<boolean> {
  if (a.organization_id && leadRow.organization_id && a.organization_id !== leadRow.organization_id) return false;
  const allowed = stageMessageAllowed(source,a.trigger,ev,depth);
  if (!allowed && a.actions.every(act=>act.type==="send_whatsapp")) return false;
  const facts = await leadFacts(db, leadRow);
  if (!triggerFires(a.trigger, ev, facts) || !conditionsMatch(a.conditions ?? [], facts)) return false;

  // Trava: só uma execução por passagem na etapa (a chave única do banco garante).
  const key = runKey(a.trigger, facts, ev);
  const { data: claim, error: claimErr } = await db
    .from("automation_runs")
    .insert({ automation_id: a.id, lead_id: leadRow.id, organization_id: leadRow.organization_id ?? a.organization_id, run_key: key })
    .select("id")
    .maybeSingle();
  if (claimErr || !claim) return false;

  const log: string[] = [];
  const followUps: TriggerEvent[] = [];
  let lead = { ...leadRow };
  let movedTo: string | null = null;
  let failed = false;

  for (const act of a.actions ?? []) {
    try {
      switch (act.type) {
        case "move_stage":
        case "move_pipeline": {
          if (!act.stage_id || act.stage_id === lead.stage_id) break;
          const { data: st } = await db
            .from("pipeline_stages")
            .select("id, name, is_won, is_lost, pipeline_id, organization_id, pipelines(name)")
            .eq("id", act.stage_id)
            .maybeSingle();
          if (!st) throw new Error("etapa de destino não existe mais");
          // Destino sempre da mesma empresa do lead.
          if (st.organization_id && lead.organization_id && st.organization_id !== lead.organization_id) {
            throw new Error("etapa de destino é de outra empresa");
          }
          if (act.type === "move_pipeline" && st.pipeline_id !== act.pipeline_id) {
            throw new Error("etapa de destino não pertence ao pipeline escolhido");
          }
          const status = st.is_won ? "ganho" : st.is_lost ? "perdido" : "aberto";
          const { data: upd, error } = await db.from("leads").update({ stage_id: st.id, status, position: 0 }).eq("id", lead.id).select("*").single();
          if (error) throw new Error(error.message);
          lead = upd;
          movedTo = st.id;
          log.push(act.type === "move_pipeline"
            ? `enviado para o pipeline "${st.pipelines?.name ?? "?"}" › "${st.name}"`
            : `movido para "${st.name}"`);
          break;
        }
        case "add_tag":
        case "remove_tag": {
          const cur = ((lead.tags ?? []) as string[]).map(String);
          const has = cur.some((t) => t.toLowerCase() === act.tag.toLowerCase());
          if (act.type === "add_tag" && has) break;
          if (act.type === "remove_tag" && !has) break;
          const next = act.type === "add_tag" ? [...cur, act.tag] : cur.filter((t) => t.toLowerCase() !== act.tag.toLowerCase());
          const { data: upd, error } = await db.from("leads").update({ tags: next }).eq("id", lead.id).select("*").single();
          if (error) throw new Error(error.message);
          lead = upd;
          log.push(`${act.type === "add_tag" ? "tag adicionada" : "tag removida"}: ${act.tag}`);
          if (act.type === "add_tag") followUps.push({ kind: "tag_added", tag: act.tag });
          break;
        }
        case "set_temperature": {
          // "Temperatura" = Classificação do lead (o que o card mostra): grava a classificação
          // (mesmo código do lead scoring) e a temperatura manual juntas.
          const code = act.value === "quente" ? "hot" : act.value === "frio" ? "cold" : "warm";
          const { data: upd, error } = await db.from("leads").update({ lead_classification: code, temperature: act.value }).eq("id", lead.id).select("*").single();
          if (error) throw new Error(error.message);
          lead = upd;
          log.push(`classificação: ${act.value}`);
          // as outras automações da etapa reconferem as condições com a classificação nova
          followUps.push({ kind: "enter" });
          break;
        }
        case "send_whatsapp": {
          if (!allowed) { log.push("WhatsApp ignorado · requer entrada individual"); break; }
          if(!a.organization_id || a.organization_id!==lead.organization_id || a.actions.filter(x=>x.type==="send_whatsapp").length!==1)
            throw new Error("ação individual inválida");
          const { sendStageMessage } = await import("./stage-message.server");
          log.push(await sendStageMessage(db,a,claim.id,await leadFacts(db,lead),act.text));
          break;
        }
        case "send_email": {
          if (source==="batch") { log.push("E-mail bloqueado em operação coletiva"); break; }
          if (!lead.email) throw new Error("lead sem e-mail");
          const { data: tpl } = await db.from("email_templates").select("subject, body, organization_id").eq("id", act.template_id).maybeSingle();
          if (!tpl) throw new Error("modelo de e-mail não encontrado");
          const { data: st } = lead.stage_id
            ? await db.from("pipeline_stages").select("name, pipelines(name)").eq("id", lead.stage_id).maybeSingle()
            : { data: null };
          const { data: owner } = await db.from("profiles").select("full_name").eq("id", a.owner_id).maybeSingle();
          const extra = { etapa: st?.name ?? "", pipeline: st?.pipelines?.name ?? "", responsavel: owner?.full_name ?? "" };
          const f = await leadFacts(db, lead);
          const subject = renderTemplate(tpl.subject, f, extra);
          const asHtml = isHtmlBody(tpl.body);
          const rendered = renderTemplate(tpl.body, f, extra, { html: asHtml });
          const html = asHtml ? sanitizeEmailHtml(rendered) : undefined;
          const body = html ? htmlToText(html) : rendered;
          const { sendGmail } = await import("@/lib/google/gmail-send.server");
          await sendGmail(a.owner_id, [lead.email], subject, body, { html });
          await db.from("lead_events").insert({
            lead_id: lead.id, owner_id: lead.owner_id, actor_id: null, kind: "email_sent",
            title: `E-mail enviado: ${subject}`, description: body.slice(0, 300),
            meta: { to: [lead.email], automation_id: a.id },
            ...(lead.organization_id ? { organization_id: lead.organization_id } : {}),
          }).then(() => null, () => null);
          log.push(`e-mail enviado: ${subject}`);
          break;
        }
        case "create_task": {
          const due = taskDueISO(act.days ?? 0, act.time ?? "10:00");
          const base: Record<string, unknown> = {
            lead_id: lead.id,
            owner_id: a.owner_id,
            title: act.title || "Follow-up",
            kind: act.kind ?? "follow_up",
            due_at: due,
            duration_minutes: act.duration || 30,
            ...(lead.organization_id ? { organization_id: lead.organization_id } : {}),
          };
          let ins = await db.from("lead_tasks").insert({ ...base, priority: act.priority ?? "media" }).select("id").single();
          if (ins.error && /priority/i.test(ins.error.message)) ins = await db.from("lead_tasks").insert(base).select("id").single();
          if (ins.error) throw new Error(ins.error.message);
          // Google Agenda de quem criou a automação (melhor esforço).
          try {
            const { upsertLeadCalendarEvent } = await import("@/lib/google/lead-calendar.server");
            const r = await upsertLeadCalendarEvent(a.owner_id, {
              title: `[${lead.name}] ${base.title}`, kind: String(base.kind), description: `Criada pela automação "${a.name}"`,
              startISO: due, durationMinutes: Number(base.duration_minutes), attendees: [], withMeet: base.kind === "reuniao", eventId: null,
            });
            if (r.eventId) await db.from("lead_tasks").update({ gcal_event_id: r.eventId, meet_link: r.meetLink }).eq("id", ins.data.id);
          } catch { /* sem Google conectado */ }
          log.push(`tarefa criada: ${base.title}`);
          break;
        }
        case "add_note": {
          const f = await leadFacts(db, lead);
          const text = renderTemplate(act.text ?? "", f);
          if (!text.trim()) break;
          const { error } = await db.from("lead_notes").insert({
            lead_id: lead.id, owner_id: lead.owner_id, author_id: null, body: `[Automação: ${a.name}] ${text}`,
            ...(lead.organization_id ? { organization_id: lead.organization_id } : {}),
          });
          if (error) throw new Error(error.message);
          log.push("anotação adicionada");
          break;
        }
      }
    } catch (e: any) {
      failed = true;
      log.push(`${ACTION_LABEL[act.type] ?? act.type}: falhou (${e?.message ?? "erro"})`);
    }
  }

  await db.from("automation_runs").update({ status: failed ? "error" : "ok", detail: log.join(" · ").slice(0, 2000) }).eq("id", claim.id);
  await journey(db, lead, `Automação: ${a.name}`, `${describeTrigger(a.trigger)} → ${log.join(" · ") || "sem ações"}`, { automation_id: a.id, run_key: key, failed });

  // Encadeamentos (com limite): entrou em outra etapa / recebeu tag.
  if (depth < MAX_DEPTH) {
    if (movedTo) await fireLeadAutomations({ leadId: lead.id, event: { kind: "enter" }, depth: depth + 1, batch: source==="batch" });
    else for (const f of followUps) await fireLeadAutomations({ leadId: lead.id, event: f, depth: depth + 1, batch: source==="batch" });
  }
  return true;
}

/**
 * Dispara as automações da etapa atual do lead para um evento (entrou na etapa,
 * recebeu tag). Nunca lança: falhas ficam no log da automação.
 */
export async function fireLeadAutomations(opts: { leadId: string; event: TriggerEvent; depth?: number; singleStage?: string; batch?: boolean }): Promise<number> {
  try {
    const db = await admin();
    const { data: lead } = await db.from("leads").select("*").eq("id", opts.leadId).maybeSingle();
    if (!lead?.stage_id) return 0;
    const list = await loadAutomations(db, lead.stage_id);
    let ran = 0;
    for (const a of list) {
      if (a.trigger?.type === "after_time") continue;
      const source = opts.batch ? "batch" : opts.singleStage===lead.stage_id ? "individual" : "indirect";
      if (await execute(db, a, lead, opts.event, opts.depth ?? 0, source)) ran++;
    }
    return ran;
  } catch (e) {
    console.error("[automations] falha ao disparar:", (e as Error).message);
    return 0;
  }
}

/**
 * Aplica uma automação (de entrada na etapa) aos leads que JÁ estão na etapa — para quem
 * entrou antes de a automação existir ou antes de ter a classificação. Cada lead só recebe
 * uma vez por passagem na etapa (mesma trava das execuções normais).
 */
export async function applyAutomationToStage(automationId: string, organizationId: string): Promise<{ checked: number; ran: number }> {
  const db = await admin();
  const { data: a } = await db.from("pipeline_automations").select("*").eq("id", automationId).maybeSingle();
  if (!a || (a.organization_id && a.organization_id !== organizationId)) return { checked: 0, ran: 0 };
  if(hasDelivery(a.actions??[])) throw new Error("Envio em massa bloqueado. Use a entrada individual do lead.");
  const t = (a as Automation).trigger?.type;
  if (t !== "on_enter" && t !== "on_enter_with_tag") return { checked: 0, ran: 0 };
  const { data: leads } = await db.from("leads").select("*").eq("stage_id", a.stage_id).limit(1000);
  let ran = 0;
  for (const l of (leads ?? []) as any[]) {
    if (l.organization_id && l.organization_id !== organizationId) continue;
    if (await execute(db, a as Automation, l, { kind: "enter" }, 0, "batch")) ran++;
  }
  return { checked: (leads ?? []).length, ran };
}

/** Automações por tempo ("X dias após entrar na etapa") que já venceram. */
export async function runDueAutomations(opts: { organizationId?: string | null; limit?: number } = {}) {
  const db = await admin();
  let q = db.from("pipeline_automations").select("*").eq("active", true);
  if (opts.organizationId) q = q.eq("organization_id", opts.organizationId);
  const { data, error } = await q;
  if (error) return { checked: 0, ran: 0 };
  const now = new Date();
  let checked = 0, ran = 0;
  for (const a of ((data ?? []) as Automation[]).filter((x) => x.trigger?.type === "after_time")) {
    const minutes = (a.trigger as { minutes: number }).minutes;
    const limitDate = new Date(now.getTime() - minutes * 60_000).toISOString();
    const { data: leads } = await db
      .from("leads")
      .select("*")
      .eq("stage_id", a.stage_id)
      .lte("stage_entered_at", limitDate)
      .limit(opts.limit ?? 200);
    if (!leads?.length) continue;
    const { data: done } = await db
      .from("automation_runs")
      .select("lead_id, run_key")
      .eq("automation_id", a.id)
      .in("lead_id", leads.map((l: any) => l.id));
    const seen = new Set((done ?? []).map((r: any) => `${r.lead_id}|${r.run_key}`));
    for (const lead of leads) {
      checked++;
      if (seen.has(`${lead.id}|${lead.stage_entered_at}`)) continue;
      if (await execute(db, a, lead, { kind: "tick", now }, 0, "batch")) ran++;
    }
  }
  return { checked, ran };
}
