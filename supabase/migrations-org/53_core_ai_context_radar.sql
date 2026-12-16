-- Core AI CRM: private, bounded context and read-only pilot radar. Additive migration.
begin;

create table public.core_ai_chat_memory (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scope_key text not null,
  lead_id uuid references public.leads(id) on delete cascade,
  turns jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id, scope_key),
  check ((scope_key = 'workspace' and lead_id is null)
      or (lead_id is not null and scope_key = lead_id::text)),
  check (jsonb_typeof(turns) = 'array' and octet_length(turns::text) <= 16000),
  check (jsonb_array_length(turns) <= 5)
);
alter table public.core_ai_chat_memory enable row level security;
revoke all on public.core_ai_chat_memory from public, anon, authenticated;
grant select, insert, update, delete on public.core_ai_chat_memory to service_role;

-- Invoker keeps existing CRM row visibility. The release remains within the two pilot funnels.
-- No guessed SLA; cases without contact are displayed separately, never labeled late.
create function public.core_ai_attention_radar(p_org uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  t timestamptz := now();
  local_date date := (t at time zone 'America/Sao_Paulo')::date;
  result jsonb;
begin
  if p_org is distinct from 'bb176c8f-59db-4d67-89ba-9ef29767ae29'::uuid
     or not coalesce(public.is_org_member(p_org), false) then
    raise exception 'Radar indisponível para esta empresa.' using errcode = '42501';
  end if;

  with base as (
    select l.id,l.name as nome,l.created_at,l.last_contact_at,l.next_action_at,p.name as funil,s.name as etapa
    from public.leads l
    join public.pipeline_stages s on s.id=l.stage_id and s.organization_id=l.organization_id
    join public.pipelines p on p.id=s.pipeline_id and p.organization_id=l.organization_id
    where l.organization_id=p_org and l.status='aberto' and l.converted_at is null
      and not coalesce(s.is_won,false) and not coalesce(s.is_lost,false)
      and s.pipeline_id in ('6c8c2e79-48fc-408e-8a1d-80975663da75','43a68719-131b-46aa-8e9a-2cd6d0633379')
  ), classified as (
    select b.*, case
      when public.core_ai_task_overdue(b.next_action_at,'aberto') then 'vencido'
      when (case
        when date_part('second', b.next_action_at) = 0
          and date_part('minute', b.next_action_at at time zone 'UTC') = 0
          and date_part('hour', b.next_action_at at time zone 'UTC') in (0,12)
        then (b.next_action_at at time zone 'UTC')::date
        else (b.next_action_at at time zone 'America/Sao_Paulo')::date
      end)=local_date then 'hoje'
      when b.last_contact_at is null and b.next_action_at is null then 'sem_contato'
      else null end as motivo
    from base b
  ), top_rows as (
    select * from classified where motivo is not null
    order by case motivo when 'vencido' then 1 when 'hoje' then 2 else 3 end,
      next_action_at nulls last, created_at, id limit 5
  )
  select jsonb_build_object(
    'checked_at',t,'local_date',local_date,
    'total_abertos',(select count(*) from base),
    'vencidos',(select count(*) from classified where motivo='vencido'),
    'hoje',(select count(*) from classified where motivo='hoje'),
    'sem_contato',(select count(*) from classified where motivo='sem_contato'),
    'fontes',jsonb_build_array('Leads abertos','Funis e etapas','Próxima ação do lead','Último contato no CRM'),
    'funis',coalesce((select jsonb_agg(distinct funil) from base),'[]'::jsonb),
    'itens',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nome',nome,'funil',funil,'etapa',etapa,
      'motivo',motivo,'entrada',created_at,'proxima_acao_em',next_action_at)
      order by case motivo when 'vencido' then 1 when 'hoje' then 2 else 3 end,
        next_action_at nulls last,created_at,id) from top_rows),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.core_ai_attention_radar(uuid) from public, anon;
grant execute on function public.core_ai_attention_radar(uuid) to authenticated;
commit;
