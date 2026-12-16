-- Additive period RPC; keep the original for older clients. Dates in São Paulo.
create or replace function public.core_ai_period_snapshot_range(p_dias integer, p_ultimo_mes boolean)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  dias integer := greatest(1, least(coalesce(p_dias, 90), 365));
  sp_now timestamp := now() at time zone 'America/Sao_Paulo';
  month_start timestamp := date_trunc('month', sp_now);
  ini timestamptz := (case when p_ultimo_mes then month_start - interval '1 month'
    else date_trunc('day', sp_now) - make_interval(days => dias - 1) end) at time zone 'America/Sao_Paulo';
  fim timestamptz := case when p_ultimo_mes then month_start at time zone 'America/Sao_Paulo' else now() end;
  res jsonb;
begin
  with st as (
    select s.id, s.name, s.is_won, s.is_lost, p.name funil
    from public.pipeline_stages s
    join public.pipelines p on p.id = s.pipeline_id and p.organization_id = s.organization_id
    where s.organization_id = 'bb176c8f-59db-4d67-89ba-9ef29767ae29'
      and s.pipeline_id in ('6c8c2e79-48fc-408e-8a1d-80975663da75', '43a68719-131b-46aa-8e9a-2cd6d0633379')
  ),
  l as (
    select l.*, st.funil, st.name etapa, st.is_won, st.is_lost
    from public.leads l join st on st.id = l.stage_id
    where l.organization_id = 'bb176c8f-59db-4d67-89ba-9ef29767ae29'
  ),
  novos as (select * from l where l.created_at >= ini and created_at < fim),
  ganhos as (
    select * from l
    where (l.converted_at >= ini and l.converted_at < fim) or (l.is_won and coalesce(l.stage_entered_at, l.updated_at) >= ini and coalesce(l.stage_entered_at, l.updated_at) < fim)
  ),
  perdidos as (select * from l where l.is_lost and coalesce(l.stage_entered_at, l.updated_at) >= ini and coalesce(l.stage_entered_at, l.updated_at) < fim),
  ev as (
    select e.kind, e.created_at from public.lead_events e join l on l.id = e.lead_id
    where e.created_at >= ini and e.created_at < fim
  ),
  tk as (
    select t.done, t.due_at, t.completed_at, t.created_at from public.lead_tasks t join l on l.id = t.lead_id
    where (t.created_at >= ini and t.created_at < fim) or (t.done and t.completed_at >= ini and t.completed_at < fim) or (not t.done and t.due_at < now())
  )
  select jsonb_build_object(
    'periodo', jsonb_build_object('de', to_char(ini at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
      'ate', to_char(case when p_ultimo_mes then month_start - interval '1 day' else sp_now end, 'DD/MM/YYYY'),
      'dias', case when p_ultimo_mes then (month_start::date - (month_start - interval '1 month')::date) else dias end),
    'leads_novos', jsonb_build_object(
      'total', (select count(*) from novos),
      'por_funil', (select coalesce(jsonb_agg(jsonb_build_object('funil', funil, 'qtd', n) order by n desc), '[]')
        from (select funil, count(*) n from novos group by funil) x),
      'por_origem', (select coalesce(jsonb_agg(jsonb_build_object('origem', o, 'qtd', n) order by n desc), '[]')
        from (select coalesce(nullif(btrim(utm_source), ''), nullif(btrim(source), ''), 'sem origem') o, count(*) n
              from novos group by 1 order by 2 desc limit 10) x),
      'por_temperatura', (select coalesce(jsonb_agg(jsonb_build_object('temperatura', t, 'qtd', n) order by n desc), '[]')
        from (select coalesce(nullif(btrim(temperature::text), ''), 'sem') t, count(*) n from novos group by 1) x),
      'por_mes', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'qtd', n) order by k), '[]')
        from (select to_char(date_trunc('month', created_at at time zone 'America/Sao_Paulo'), 'MM/YYYY') m,
                     date_trunc('month', created_at at time zone 'America/Sao_Paulo') k, count(*) n
              from novos group by 1, 2) x),
      'por_semana', (select coalesce(jsonb_agg(jsonb_build_object('semana', w, 'qtd', n) order by k), '[]')
        from (select to_char(date_trunc('week', created_at at time zone 'America/Sao_Paulo'), 'DD/MM') w,
                     date_trunc('week', created_at at time zone 'America/Sao_Paulo') k, count(*) n
              from novos group by 1, 2) x)),
    'ganhos', jsonb_build_object('qtd', (select count(*) from ganhos),
      'valor', (select round(coalesce(sum(value), 0)::numeric, 2) from ganhos),
      'por_funil', (select coalesce(jsonb_agg(jsonb_build_object('funil', funil, 'qtd', n, 'valor', v) order by n desc), '[]')
        from (select funil, count(*) n, round(coalesce(sum(value), 0)::numeric, 2) v from ganhos group by funil) x)),
    'perdidos', jsonb_build_object('qtd', (select count(*) from perdidos),
      'por_etapa', (select coalesce(jsonb_agg(jsonb_build_object('etapa', etapa, 'qtd', n) order by n desc), '[]')
        from (select etapa, count(*) n from perdidos group by etapa) x)),
    'conversao_dos_novos', jsonb_build_object(
      'novos', (select count(*) from novos),
      'ganhos_entre_os_novos', (select count(*) from novos where converted_at is not null or is_won),
      'perdidos_entre_os_novos', (select count(*) from novos where is_lost)),
    'abertos_agora_por_etapa', (select coalesce(jsonb_agg(jsonb_build_object('funil', funil, 'etapa', etapa, 'qtd', n, 'valor', v)), '[]')
      from (select funil, etapa, count(*) n, round(coalesce(sum(value), 0)::numeric, 2) v
            from l where status = 'aberto' and not is_won and not is_lost group by funil, etapa order by funil, n desc) x),
    'movimentacoes', jsonb_build_object('total', (select count(*) from ev),
      'por_tipo', (select coalesce(jsonb_agg(jsonb_build_object('tipo', kind, 'qtd', n) order by n desc), '[]')
        from (select kind, count(*) n from ev group by kind) x),
      'mudancas_de_etapa_por_mes', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'qtd', n) order by k), '[]')
        from (select to_char(date_trunc('month', created_at at time zone 'America/Sao_Paulo'), 'MM/YYYY') m,
                     date_trunc('month', created_at at time zone 'America/Sao_Paulo') k, count(*) n
              from ev where kind = 'stage_changed' group by 1, 2) x)),
    'tarefas', jsonb_build_object(
      'criadas', (select count(*) from tk where created_at >= ini and created_at < fim),
      'concluidas', (select count(*) from tk where done and completed_at >= ini and completed_at < fim),
      'vencidas_abertas_agora', (select count(*) from tk where not done and due_at < now()))
  ) into res;
  return res;
end $$;
revoke all on function public.core_ai_period_snapshot_range(integer, boolean) from public, anon;
grant execute on function public.core_ai_period_snapshot_range(integer, boolean) to authenticated;
