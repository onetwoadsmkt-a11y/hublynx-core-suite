-- 51 — Core AI: análise de cada parte do sistema (15/12/2026)
--
-- Junta em números a operação inteira para o Core AI analisar módulo a módulo: Projetos (situação,
-- prazo, progresso, etapa atual, tarefas abertas/atrasadas/do cliente por projeto), Tarefas (abertas,
-- atrasadas, hoje, próximos 7 dias, sem prazo, sem responsável, por prioridade e por pessoa),
-- Agenda dos leads (agendamentos abertos, atrasados, hoje, 7 dias, por tipo) e entregas recentes.
-- Regra de atraso igual à do Core (src/lib/tasks/pending.ts): com horário vence na hora; só com dia,
-- a partir do dia seguinte (dia em Brasília). Vão nomes de projetos e da equipe; nenhum telefone ou
-- e-mail. Só leitura, RLS (security invoker). Pode rodar mais de uma vez.

-- Prazo "só com dia" (meia-noite ou meio-dia exatos, em UTC ou Brasília) × prazo com horário
create or replace function public.core_ai_task_overdue(p_due timestamptz, p_status text)
returns boolean language sql stable set search_path = '' as $$
  select case
    when p_due is null or coalesce(p_status, '') in ('concluido', 'cancelado') then false
    when date_part('second', p_due) = 0 and date_part('minute', p_due at time zone 'UTC') = 0
         and (date_part('hour', p_due at time zone 'UTC') in (0, 12) or date_part('hour', p_due at time zone 'America/Sao_Paulo') in (0, 12))
      then (case when date_part('hour', p_due at time zone 'UTC') in (0, 12) then (p_due at time zone 'UTC')::date
                 else (p_due at time zone 'America/Sao_Paulo')::date end) < (now() at time zone 'America/Sao_Paulo')::date
    else p_due < now()
  end
$$;
grant execute on function public.core_ai_task_overdue(timestamptz, text) to authenticated;

create or replace function public.core_ai_operation_snapshot(p_org uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  res jsonb;
begin
  with
  pj as (
    select p.id, left(p.name, 80) nome, coalesce(p.status, '') status, p.progress, p.start_date, p.due_date, p.manager_id
    from public.projects p where p.organization_id = p_org
  ),
  ativo as (select * from pj where status not in ('concluido', 'cancelado', 'em_pausa', 'pausado', 'arquivado')),
  tk as (
    select t.id, t.project_id, t.assignee_id, coalesce(t.status, '') status, t.priority, t.due_date, t.completed_at, t.created_at,
      coalesce(t.responsible_type, 'equipe') resp_tipo,
      -- dia do prazo: "só com dia" usa a data gravada; com horário, o dia em Brasília
      case when date_part('hour', t.due_date at time zone 'UTC') in (0, 12) and date_part('minute', t.due_date at time zone 'UTC') = 0
           then (t.due_date at time zone 'UTC')::date else (t.due_date at time zone 'America/Sao_Paulo')::date end dia,
      public.core_ai_task_overdue(t.due_date, t.status) atrasada,
      (t.due_date is not null and not public.core_ai_task_overdue(t.due_date, t.status)
        and coalesce(t.status, '') not in ('concluido', 'cancelado')
        and (case when date_part('hour', t.due_date at time zone 'UTC') in (0, 12) and date_part('minute', t.due_date at time zone 'UTC') = 0
                  then (t.due_date at time zone 'UTC')::date else (t.due_date at time zone 'America/Sao_Paulo')::date end) = v_hoje) vence_hoje,
      coalesce(t.status, '') not in ('concluido', 'cancelado') aberta
    from public.tasks t
    where t.organization_id = p_org and coalesce(t.status, '') <> 'cancelado'
  ),
  etapa_atual as (
    select distinct on (s.project_id) s.project_id, left(s.name, 60) etapa
    from public.project_stages s join ativo a on a.id = s.project_id
    where coalesce(s.status, '') <> 'done'
    order by s.project_id, s.sort_order, s.created_at
  ),
  ag as (
    select k.id, k.kind, k.done, k.due_at, k.completed_at, k.owner_id
    from public.lead_tasks k join public.leads l on l.id = k.lead_id
    where l.organization_id = p_org
  )
  select jsonb_build_object(
    'hoje', to_char(v_hoje, 'DD/MM/YYYY'),
    'projetos', jsonb_build_object(
      'total', (select count(*) from pj),
      'por_status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select coalesce(nullif(status, ''), 'sem') status, count(*) n from pj group by 1) z),
      'ativos', (select count(*) from ativo),
      'ativos_com_atraso', (select count(distinct a.id) from ativo a join tk on tk.project_id = a.id and tk.atrasada),
      'ativos_prazo_vencido', (select count(*) from ativo where due_date < v_hoje),
      'progresso_medio', (select round(avg(progress)::numeric, 1) from ativo),
      'lista', (select coalesce(jsonb_agg(x order by x.atrasadas desc, x.prazo nulls last), '[]') from (
          select a.nome projeto, a.status, a.progress progresso, to_char(a.due_date, 'DD/MM/YYYY') prazo_fmt, a.due_date prazo,
            (a.due_date - v_hoje) dias_para_prazo, e.etapa etapa_atual, left(pr.full_name, 60) gestor,
            count(tk.id) filter (where tk.aberta) abertas,
            count(tk.id) filter (where tk.atrasada) atrasadas,
            count(tk.id) filter (where tk.atrasada and tk.resp_tipo = 'cliente') atrasadas_do_cliente,
            count(tk.id) filter (where tk.vence_hoje) vencem_hoje,
            count(tk.id) filter (where tk.status = 'concluido' and tk.completed_at >= now() - interval '7 days') concluidas_7_dias,
            max(v_hoje - tk.dia) filter (where tk.atrasada) maior_atraso_dias
          from ativo a
          left join tk on tk.project_id = a.id
          left join etapa_atual e on e.project_id = a.id
          left join public.profiles pr on pr.id = a.manager_id
          group by a.id, a.nome, a.status, a.progress, a.due_date, e.etapa, pr.full_name
          order by count(tk.id) filter (where tk.atrasada) desc, a.due_date nulls last
          limit 25) x)),
    'tarefas', jsonb_build_object(
      'abertas', (select count(*) from tk where aberta),
      'atrasadas', (select count(*) from tk where atrasada),
      'atrasadas_de_projeto', (select count(*) from tk where atrasada and project_id is not null),
      'atrasadas_soltas', (select count(*) from tk where atrasada and project_id is null),
      'atrasadas_do_cliente', (select count(*) from tk where atrasada and resp_tipo = 'cliente'),
      'vencem_hoje', (select count(*) from tk where vence_hoje),
      'proximos_7_dias', (select count(*) from tk where aberta and not atrasada and due_date >= now() and due_date < now() + interval '7 days'),
      'sem_prazo', (select count(*) from tk where aberta and due_date is null),
      'sem_responsavel', (select count(*) from tk where aberta and assignee_id is null and resp_tipo <> 'cliente'),
      'concluidas_7_dias', (select count(*) from tk where status = 'concluido' and completed_at >= now() - interval '7 days'),
      'concluidas_30_dias', (select count(*) from tk where status = 'concluido' and completed_at >= now() - interval '30 days'),
      'criadas_30_dias', (select count(*) from tk where created_at >= now() - interval '30 days'),
      'atraso_mediano_dias', (select percentile_cont(0.5) within group (order by v_hoje - dia) from tk where atrasada),
      'abertas_por_prioridade', (select coalesce(jsonb_object_agg(pri, n), '{}') from (select coalesce(nullif(priority::text, ''), 'sem') pri, count(*) n from tk where aberta group by 1) z),
      'abertas_por_status', (select coalesce(jsonb_object_agg(st, n), '{}') from (select coalesce(nullif(status, ''), 'sem') st, count(*) n from tk where aberta group by 1) z),
      'prioritarias_atrasadas', (select count(*) from tk where atrasada and lower(coalesce(priority::text, '')) in ('alta', 'urgente', 'high', 'urgent')),
      'por_pessoa', (select coalesce(jsonb_agg(x), '[]') from (
          select coalesce(left(pr.full_name, 60), 'sem responsável') pessoa, count(*) filter (where tk.aberta) abertas,
            count(*) filter (where tk.atrasada) atrasadas, count(*) filter (where tk.vence_hoje) hoje,
            count(*) filter (where tk.status = 'concluido' and tk.completed_at >= now() - interval '7 days') concluidas_7_dias
          from tk left join public.profiles pr on pr.id = tk.assignee_id
          where tk.resp_tipo <> 'cliente'
          group by pr.full_name
          having count(*) filter (where tk.aberta) > 0 or count(*) filter (where tk.status = 'concluido' and tk.completed_at >= now() - interval '7 days') > 0
          order by count(*) filter (where tk.atrasada) desc, count(*) filter (where tk.aberta) desc
          limit 15) x)),
    'agenda_leads', jsonb_build_object(
      'abertos', (select count(*) from ag where not done),
      'atrasados', (select count(*) from ag where not done and due_at < now()),
      'hoje', (select count(*) from ag where not done and (due_at at time zone 'America/Sao_Paulo')::date = v_hoje and due_at >= now()),
      'proximos_7_dias', (select count(*) from ag where not done and due_at >= now() and due_at < now() + interval '7 days'),
      'sem_data', (select count(*) from ag where not done and due_at is null),
      'concluidos_7_dias', (select count(*) from ag where done and completed_at >= now() - interval '7 days'),
      'abertos_por_tipo', (select coalesce(jsonb_object_agg(coalesce(kind, 'outro'), n), '{}') from (select kind, count(*) n from ag where not done group by kind) z),
      'por_pessoa', (select coalesce(jsonb_agg(x), '[]') from (
          select coalesce(left(pr.full_name, 60), 'sem dono') pessoa, count(*) filter (where not ag.done) abertos,
            count(*) filter (where not ag.done and ag.due_at < now()) atrasados,
            count(*) filter (where ag.done and ag.completed_at >= now() - interval '7 days') concluidos_7_dias
          from ag left join public.profiles pr on pr.id = ag.owner_id
          group by pr.full_name having count(*) filter (where not ag.done) > 0
          order by count(*) filter (where not ag.done and ag.due_at < now()) desc limit 12) x))
  ) into res;
  return res;
end $$;
revoke all on function public.core_ai_operation_snapshot(uuid) from public, anon;
grant execute on function public.core_ai_operation_snapshot(uuid) to authenticated;

-- Conferência (só números):
-- select public.core_ai_operation_snapshot('bb176c8f-59db-4d67-89ba-9ef29767ae29') -> 'tarefas' - 'por_pessoa';
