-- 48 — Core AI: listas de leads montadas pelo próprio Core (15/12/2026)
--
-- O chat entende pedidos como "quais são os leads em reunião realizada", "leads quentes sem
-- próxima ação", "leads do Meta dos últimos 30 dias" e mostra a lista na tela (nome, contato,
-- etapa, classificação, origem, valor, entrada, último contato, próxima ação, dias na etapa).
-- Nada disso vai para o Gemini: a busca é feita aqui, sob a RLS do CRM (security invoker),
-- e não gasta análise do Core AI. Só leitura. Pode rodar mais de uma vez.

-- Funis e etapas da empresa (para o chat reconhecer os nomes na pergunta)
create or replace function public.core_ai_list_catalog(p_org uuid)
returns table(funil text, etapa text, ganho boolean, perdido boolean)
language sql stable security invoker set search_path = '' as $$
  select p.name::text, s.name::text, coalesce(s.is_won, false), coalesce(s.is_lost, false)
  from public.pipeline_stages s
  join public.pipelines p on p.id = s.pipeline_id and p.organization_id = s.organization_id
  where s.organization_id = p_org
  order by p.position nulls last, p.name, s.position nulls last, s.name
$$;
revoke all on function public.core_ai_list_catalog(uuid) from public, anon;
grant execute on function public.core_ai_list_catalog(uuid) to authenticated;

-- Lista filtrada. Filtros (todos opcionais), em jsonb:
--   funis[], etapas[] (nome exato, sem diferença de acento/maiúscula), situacao abertos|ganhos|perdidos|todos,
--   temperaturas[] quente|morno|frio|nutricao, origem (texto), entrada_dias, acao_vencida, sem_proxima_acao,
--   parado_dias, sem_contato_dias, cidade, estado, busca (nome), valor_min, ordem, limite (até 2000)
create or replace function public.core_ai_list_leads(p_org uuid, filtros jsonb default '{}'::jsonb)
returns table(
  id uuid, nome text, telefone text, email text, funil text, etapa text, situacao text,
  classificacao text, origem text, campanha text, valor numeric, cidade text, estado text,
  entrada timestamptz, ultimo_contato timestamptz, proxima_acao text, proxima_acao_em timestamptz,
  acao_vencida boolean, dias_na_etapa integer, total bigint
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  f jsonb := coalesce(filtros, '{}'::jsonb);
  situ text := coalesce(nullif(f->>'situacao', ''), 'abertos');
  lim integer := greatest(1, least(coalesce((f->>'limite')::int, 300), 2000));
  ordem text := coalesce(nullif(f->>'ordem', ''), 'recentes');
  acentos constant text := 'áàâãäéèêëíìîïóòôõöúùûüçñ';
  sem constant text := 'aaaaaeeeeiiiiooooouuuucn';
  etapas text[];
  funis text[];
  temps text[];
begin
  select array_agg(translate(lower(btrim(x)), acentos, sem)) into etapas from jsonb_array_elements_text(coalesce(f->'etapas', '[]')) x;
  select array_agg(translate(lower(btrim(x)), acentos, sem)) into funis from jsonb_array_elements_text(coalesce(f->'funis', '[]')) x;
  select array_agg(lower(btrim(x))) into temps from jsonb_array_elements_text(coalesce(f->'temperaturas', '[]')) x;

  return query
  with base as (
    select l.*, p.name::text as p_name, s.name::text as s_name,
      coalesce(s.is_won, false) as s_won, coalesce(s.is_lost, false) as s_lost,
      case lower(btrim(coalesce(l.lead_classification, '')))
        when 'hot' then 'quente' when 'quente' then 'quente'
        when 'warm' then 'morno' when 'morno' then 'morno'
        when 'cold' then 'frio' when 'frio' then 'frio'
        when 'nutrition' then 'nutricao' when 'nutricao' then 'nutricao' when 'nutrição' then 'nutricao'
        else case when lower(btrim(coalesce(l.temperature::text, ''))) in ('quente','morno','frio')
                  then lower(btrim(l.temperature::text)) end
      end as temp
    from public.leads l
    left join public.pipeline_stages s on s.id = l.stage_id and s.organization_id = l.organization_id
    left join public.pipelines p on p.id = s.pipeline_id and p.organization_id = l.organization_id
    where l.organization_id = p_org
  ), marcado as (
    select b.*,
      case when b.converted_client_id is not null or b.s_won then 'ganho'
           when b.s_lost then 'perdido' else 'aberto' end as sit
    from base b
  ), filtrado as (
    select m.* from marcado m
    where (situ = 'todos'
        or (situ = 'abertos' and m.sit = 'aberto')
        or (situ = 'ganhos' and m.sit = 'ganho')
        or (situ = 'perdidos' and m.sit = 'perdido'))
      and (etapas is null or translate(lower(btrim(m.s_name)), acentos, sem) = any(etapas))
      and (funis is null or translate(lower(btrim(m.p_name)), acentos, sem) = any(funis))
      and (temps is null or m.temp = any(temps))
      and (nullif(f->>'origem', '') is null or concat_ws(' ', m.source, m.utm_source, m.utm_medium, m.utm_campaign)
            ilike '%' || (f->>'origem') || '%')
      and (nullif(f->>'entrada_dias', '') is null or m.created_at >=
            (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
            - make_interval(days => greatest(1, (f->>'entrada_dias')::int) - 1))
      and (coalesce((f->>'acao_vencida')::boolean, false) = false or m.next_action_at < now())
      and (coalesce((f->>'sem_proxima_acao')::boolean, false) = false
            or (nullif(btrim(m.next_action), '') is null and m.next_action_at is null))
      and (nullif(f->>'parado_dias', '') is null
            or coalesce(m.stage_entered_at, m.created_at) <= now() - make_interval(days => (f->>'parado_dias')::int))
      and (nullif(f->>'sem_contato_dias', '') is null
            or coalesce(m.last_contact_at, m.created_at) <= now() - make_interval(days => (f->>'sem_contato_dias')::int))
      and (nullif(f->>'cidade', '') is null or translate(lower(m.city), acentos, sem) ilike '%' || translate(lower(f->>'cidade'), acentos, sem) || '%')
      and (nullif(f->>'estado', '') is null or upper(btrim(m.state)) = upper(btrim(f->>'estado')))
      and (nullif(f->>'busca', '') is null or translate(lower(m.name), acentos, sem) ilike '%' || translate(lower(f->>'busca'), acentos, sem) || '%')
      and (nullif(f->>'valor_min', '') is null or coalesce(m.value, 0) >= (f->>'valor_min')::numeric)
  )
  select x.id, x.name::text, x.phone::text, x.email::text, x.p_name, x.s_name, x.sit,
    x.temp, nullif(concat_ws(' / ', nullif(btrim(x.utm_source), ''), nullif(btrim(x.source), '')), ''),
    nullif(btrim(x.utm_campaign), ''), x.value, x.city::text, x.state::text,
    x.created_at, x.last_contact_at, nullif(btrim(x.next_action), ''), x.next_action_at,
    coalesce(x.next_action_at < now(), false),
    greatest(0, extract(day from now() - coalesce(x.stage_entered_at, x.created_at)))::int,
    count(*) over ()
  from filtrado x
  order by
    case when ordem = 'valor' then coalesce(x.value, 0) end desc nulls last,
    case when ordem = 'parado' then coalesce(x.stage_entered_at, x.created_at) end asc nulls last,
    case when ordem = 'proxima_acao' then x.next_action_at end asc nulls last,
    case when ordem = 'antigos' then x.created_at end asc nulls last,
    case when ordem = 'nome' then lower(x.name) end asc nulls last,
    x.created_at desc, x.id
  limit lim;
end $$;
revoke all on function public.core_ai_list_leads(uuid, jsonb) from public, anon;
grant execute on function public.core_ai_list_leads(uuid, jsonb) to authenticated;

-- Conferência (só contagem, sem dados pessoais): quantos leads abertos a sua sessão enxerga
-- select count(*) from public.core_ai_list_leads('bb176c8f-59db-4d67-89ba-9ef29767ae29', '{"limite":2000}');
