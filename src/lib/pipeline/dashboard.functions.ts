import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scopeOrganization } from "@/lib/org/filter";
import { fetchAllRows } from "@/lib/supabase-paging";
import { classifyStage } from "./funnel";

const uuid = z.string().uuid();

export const pipelineDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        // "all" (ou nada) = todos os pipelines da empresa (visão geral, padrão do Dashboard).
        pipelineId: z.union([uuid, z.literal("all")]).optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        organizationId: uuid.optional(),
        includeHistory: z.boolean().optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;

    // Só os pipelines da empresa aberta (quem participa de várias empresas não mistura dados).
    const { data: pipelines } = await scopeOrganization(
      supabase.from("pipelines").select("id,name").order("position"),
      data.organizationId,
    );
    const base = (pipelines ?? []) as { id: string; name: string }[];

    // Quantos leads há hoje em cada pipeline (mostrado no seletor).
    const counts = new Map<string, number>();
    if (base.length > 0) {
      const { data: allStages } = await supabase
        .from("pipeline_stages")
        .select("id,pipeline_id")
        .in("pipeline_id", base.map((p) => p.id));
      const byPipe = new Map<string, string[]>();
      for (const s of (allStages ?? []) as { id: string; pipeline_id: string }[]) {
        (byPipe.get(s.pipeline_id) ?? byPipe.set(s.pipeline_id, []).get(s.pipeline_id)!).push(s.id);
      }
      await Promise.all(
        base.map(async (p) => {
          const ids = byPipe.get(p.id) ?? [];
          if (ids.length === 0) return counts.set(p.id, 0);
          const { count } = await scopeOrganization(
            supabase.from("leads").select("id", { count: "exact", head: true }).in("stage_id", ids),
            data.organizationId,
          );
          counts.set(p.id, count ?? 0);
        }),
      );
    }
    const list = base.map((p) => ({ ...p, leads: counts.get(p.id) ?? 0 }));
    // Padrão = todos os pipelines (geral). Um pipeline escolhido (e ainda existente) filtra só ele.
    const picked = data.pipelineId && data.pipelineId !== "all" ? list.find((p) => p.id === data.pipelineId) ?? null : null;
    const allPipes = !picked;
    const scope = picked ? [picked] : list;
    const current = list.length === 0
      ? null
      : picked ?? { id: "all", name: "Todos os pipelines", leads: list.reduce((a, p) => a + p.leads, 0) };

    const order = new Map(list.map((p, i) => [p.id, i]));
    const { data: stageRows } = scope.length
      ? await supabase
          .from("pipeline_stages")
          .select("id,name,color,position,is_won,is_lost,pipeline_id")
          .in("pipeline_id", scope.map((p) => p.id))
          .order("position")
      : { data: [] as never[] };
    // Etapas na ordem dos pipelines e, dentro de cada um, na ordem das colunas.
    const stages = [...((stageRows ?? []) as { pipeline_id: string; position: number }[])].sort(
      (a, b) => (order.get(a.pipeline_id) ?? 0) - (order.get(b.pipeline_id) ?? 0) || a.position - b.position,
    ) as typeof stageRows;

    const stageIds = (stages ?? []).map((s) => s.id);

    type Row = {
      id: string;
      name: string;
      stage_id: string | null;
      value: number | null;
      source: string | null;
      created_at: string;
      temperature: string | null;
      tags: string[] | null;
      lead_classification: string | null;
      converted_at: string | null;
      updated_at: string;
    };

    let leads: Row[] = [];
    let previousLeads: Row[] = [];

    const isFirst = !!picked && !!base[0] && picked.id === base[0].id;

    const fetchRange = async (fromDay?: string, toDay?: string) => {
      if (stageIds.length === 0 && !allPipes) return [] as Row[];
      const build = () => {
        let q = scopeOrganization(
          supabase
            .from("leads")
            .select(
              "id,name,stage_id,value,source,created_at,temperature,tags,lead_classification,converted_at,updated_at",
            ),
          data.organizationId,
        );
        // Todos os pipelines: todos os leads da empresa (inclusive sem etapa).
        if (!allPipes) {
          q = isFirst
            ? q.or(`stage_id.in.(${stageIds.join(",")}),stage_id.is.null`)
            : q.in("stage_id", stageIds);
        }
        if (fromDay) q = q.gte("created_at", `${fromDay}T00:00:00-03:00`);
        if (toDay) q = q.lt("created_at", new Date(new Date(`${toDay}T00:00:00-03:00`).getTime()+86400000).toISOString());
        return q.order("created_at", { ascending: true }).order("id", { ascending: true });
      };
      return (await fetchAllRows(build)) as unknown as Row[];
    };

    const allTime = !data.from && !data.to;
    const previousRange = async () => {
      if (!data.from || !data.to) return [] as Row[];
      const start = new Date(data.from+"T00:00:00Z");
      const end = new Date(data.to+"T00:00:00Z");
      const days = Math.max(1, Math.round((end.getTime()-start.getTime())/86400000)+1);
      const iso = (d:Date)=>d.toISOString().slice(0,10);
      return fetchRange(iso(new Date(start.getTime()-days*86400000)),iso(new Date(start.getTime()-86400000)));
    };
    const [periodRows, priorRows, fullRows] = await Promise.all([
      fetchRange(data.from,data.to), previousRange(), allTime ? Promise.resolve(null) : fetchRange()
    ]);
    leads=periodRows;
    previousLeads=priorRows;
    const allLeads=fullRows??leads;

    // Quando cada lead entrou numa etapa de ganho (histórico gravado pelo gatilho de etapa).
    // Usado no gráfico de evolução e nos ganhos fechados no período.
    const wonStageIds = (stages ?? []).filter((s) => classifyStage(s) === "ganho").map((s) => s.id);
    let winEvents: { lead_id: string; created_at: string }[] = [];
    if (wonStageIds.length > 0) {
      const since = new Date(Date.now() - 400 * 86400000).toISOString();
      const { data: ev } = await supabase
        .from("lead_events")
        .select("lead_id,created_at")
        .eq("kind", "stage_changed")
        .in("meta->>to", wonStageIds)
        .gte("created_at", since)
        .order("created_at", { ascending: true })
        .limit(5000);
      winEvents = (ev ?? []) as { lead_id: string; created_at: string }[];
    }

    let tags: Awaited<ReturnType<typeof import("./tags.server").readPipelineTags>> = [];
    if (picked) {
      const { readPipelineTags } = await import("./tags.server");
      tags = await readPipelineTags(picked.id);
    } else if (list.length) {
      // Geral: tags de todos os pipelines, uma por nome (slug).
      const { readTagsForPipelines } = await import("./tags.server");
      const byPipe = await readTagsForPipelines(list.map((p) => p.id));
      const seen = new Set<string>();
      for (const p of list) for (const t of byPipe[p.id] ?? []) {
        const k = t.slug.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        tags.push(t);
      }
    }

    // Funil por objetivo: etapas por onde cada lead do período passou (histórico da jornada)
    // e os objetivos definidos para este pipeline.
    const stageHistory: Record<string, string[]> = {};
    const movementEvents: {lead_id:string;stage_id:string;created_at:string}[] = [];
    if(data.includeHistory !== false){
      const cohortIds = new Set([...leads,...previousLeads].map(l=>l.id));
      const ids = [...new Set(allLeads.map(l=>l.id).concat([...cohortIds]))];
      const chunks:string[][]=[];
      for(let i=0;i<ids.length;i+=200)chunks.push(ids.slice(i,i+200));
      const fromISO=data.from?new Date(data.from+"T00:00:00-03:00").toISOString():null;
      const toISO=data.to?new Date(new Date(data.to+"T00:00:00-03:00").getTime()+86400000).toISOString():null;
      for(let i=0;i<chunks.length;i+=4){
        await Promise.all(chunks.slice(i,i+4).map(async chunk=>{
          const historical=chunk.filter(id=>cohortIds.has(id));
          const movementOnly=chunk.filter(id=>!cohortIds.has(id));
          const read=async (group:string[],limited:boolean)=>{
            if(!group.length)return;
            const ev=await fetchAllRows(()=>{
              let q=supabase.from("lead_events").select("id,lead_id,meta,created_at").eq("kind","stage_changed").in("lead_id",group);
              if(limited&&fromISO)q=q.gte("created_at",fromISO);
              if(limited&&toISO)q=q.lt("created_at",toISO);
              return q.order("created_at").order("id");
            });
            for(const e of ev as {lead_id:string;meta:any;created_at:string}[]){
              if(!limited){const arr=(stageHistory[e.lead_id]??=[]);if(e.meta?.from&&!arr.includes(e.meta.from))arr.push(e.meta.from);if(e.meta?.to&&!arr.includes(e.meta.to))arr.push(e.meta.to);}
              if(e.meta?.to&&(!fromISO||Date.parse(e.created_at)>=Date.parse(fromISO))&&(!toISO||Date.parse(e.created_at)<Date.parse(toISO)))movementEvents.push({lead_id:e.lead_id,stage_id:e.meta.to,created_at:e.created_at});
            }
          };
          await read(historical,false);
          await read(movementOnly,true);
        }));
      }
    }
    let goals = null as Awaited<ReturnType<typeof import("./funnel-goals.server").readFunnelGoals>> | null;
    if (picked) {
      const { readFunnelGoals } = await import("./funnel-goals.server");
      goals = await readFunnelGoals(picked.id);
    } else if (list.length) {
      // Geral: o papel de cada etapa vem dos objetivos do seu pipeline; objetivo = ganho, sem metas.
      const { readFunnelGoals } = await import("./funnel-goals.server");
      const { DEFAULT_GOALS } = await import("./funnel-goals");
      const all = await Promise.all(list.map((p) => readFunnelGoals(p.id)));
      goals = { ...DEFAULT_GOALS, stageMap: Object.assign({}, ...all.map((g) => g.stageMap)) };
    }

    return {
      pipelines: list,
      pipeline: current,
      allPipelines: allPipes && list.length > 0,
      stages: stages ?? [],
      tags,
      leads,
      previousLeads,
      allLeads,
      winEvents,
      stageHistory,
      movementEvents,
      goals,
    };
  });

