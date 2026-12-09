import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scopeOrganization } from "@/lib/org/filter";
import { fetchAllRows } from "@/lib/supabase-paging";
import type { ReportEvent, ReportLead } from "./report-analysis";

/**
 * Dados do relatório completo do Dashboard (botão "Exportar PDF"): leads atuais do escopo
 * com os campos de detalhe, o histórico da jornada (lead_events) e o nome dos responsáveis.
 * Só é chamado no clique — o Dashboard continua leve. Tudo pelo cliente do usuário (RLS).
 */
export const dashboardReportData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        stageIds: z.array(z.string().uuid()).max(500),
        /** Visão geral: inclui leads sem etapa. */
        includeNoStage: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    if (!data.stageIds.length && !data.includeNoStage) return { leads: [], events: [], people: {} };

    const cols =
      "id,name,company,stage_id,value,source,utm_source,utm_campaign,created_at,tags,lead_classification,temperature," +
      "assignee_id,owner_id,converted_at,converted_client_id,last_contact_at,stage_entered_at,kommo:metadata->>kommo_id";
    const build = () => {
      let q = scopeOrganization(db.from("leads").select(cols), data.organizationId);
      if (data.stageIds.length) {
        q = data.includeNoStage
          ? q.or(`stage_id.in.(${data.stageIds.join(",")}),stage_id.is.null`)
          : q.in("stage_id", data.stageIds);
      }
      return q.order("created_at", { ascending: true }).order("id", { ascending: true });
    };
    let leads: ReportLead[];
    try {
      leads = (await fetchAllRows(build)) as ReportLead[];
    } catch {
      // Banco sem stage_entered_at: segue sem ela (o tempo na etapa sai do histórico).
      const fallback = () => {
        let q = scopeOrganization(db.from("leads").select(cols.replace("stage_entered_at,", "")), data.organizationId);
        if (data.stageIds.length) {
          q = data.includeNoStage
            ? q.or(`stage_id.in.(${data.stageIds.join(",")}),stage_id.is.null`)
            : q.in("stage_id", data.stageIds);
        }
        return q.order("created_at", { ascending: true }).order("id", { ascending: true });
      };
      leads = (await fetchAllRows(fallback)) as ReportLead[];
    }

    // Histórico: mudanças de etapa e ações de pessoas (para tempo na etapa, jornada e 1º atendimento).
    const events: ReportEvent[] = [];
    const ids = leads.map((l) => l.id);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
    for (let i = 0; i < chunks.length; i += 4) {
      const parts = await Promise.all(
        chunks.slice(i, i + 4).map((chunk) =>
          fetchAllRows(() =>
            db
              .from("lead_events")
              .select("lead_id,kind,actor_id,created_at,mfrom:meta->>from,mto:meta->>to")
              .in("lead_id", chunk)
              .order("created_at", { ascending: true })
              .order("id", { ascending: true }),
          ).catch(() => [] as ReportEvent[]),
        ),
      );
      for (const p of parts) events.push(...(p as ReportEvent[]));
    }

    // Nomes de quem cuida dos leads.
    const personIds = [...new Set(leads.flatMap((l) => [l.assignee_id, l.owner_id]).filter(Boolean))] as string[];
    const people: Record<string, string> = {};
    for (let i = 0; i < personIds.length; i += 200) {
      const { data: rows } = await db.from("profiles").select("id,full_name,email").in("id", personIds.slice(i, i + 200));
      for (const r of (rows ?? []) as { id: string; full_name: string | null; email?: string | null }[]) {
        people[r.id] = r.full_name?.trim() || r.email?.split("@")[0] || "Sem nome";
      }
    }

    return { leads, events, people };
  });
