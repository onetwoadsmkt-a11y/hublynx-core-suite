-- 49 — Core AI: base de conhecimento da empresa, de ponta a ponta (15/12/2026)
--
-- Uma "varredura" de todos os leads do Kanban (todos os funis), das respostas dos formulários
-- (formulários do Core, Lead Pro, Kommo, Make/Meta), das tarefas e anotações, transformada em
-- números agregados que o Core AI usa para responder perguntas gerais com o sistema inteiro:
-- funil por etapa, evolução mensal, origens e campanhas, classificação × resultado, perfil de
-- respostas que mais converte, tempo até ganhar, primeiro atendimento, tarefas, responsáveis e
-- cidades. Nenhum nome, telefone ou e-mail de lead sai daqui. Roda sob a RLS do CRM (security
-- invoker): cada pessoa só soma o que já pode ver. Só leitura. Pode rodar mais de uma vez.

create or replace function public.core_ai_knowledge_snapshot(p_org uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  acentos constant text := 'áàâãäéèêëíìîïóòôõöúùûüçñ';
  sem constant text := 'aaaaaeeeeiiiiooooouuuucn';
  -- chaves de cadastro, técnicas ou pessoais: nunca entram como "resposta"
  pular constant text := '^(name|nome|fullname|nomecompleto|primeironome|sobrenome|email|mail|phone|telefone|celular|whatsapp|whats|fone|tel|city|cidade|state|estado|uf|company|empresa|source|origem|canal|value|valor|leadscore|score|scoretotal|leadclassification|classificacao|classification|utmsource|utmmedium|utmcampaign|utmterm|utmcontent|campanha|anuncio|conjunto|gclid|fbclid|gbraid|wbraid|gadsource|gadcampaignid|landingurl|referrer|page|url|form|formid|formname|submissionid|event|eventid|schemaversion|organizationid|createdat|criadoem|updatedat|status|tags|utm|lead|leadid|kanbantarget|mergedat|leadpro|tagsformulario|respostas|medium|conteudo|kommoid|kommocamposlead|id|ip|useragent|cpf|cnpj|cep|endereco|address|rua|numero|bairro|token|senha|password|consent|consentimento|lgpd|aceite|termos|googleads|form_name|pipeline|stage|etapa|responsavel|assignee|owner)$';
  privado constant text := '(nome|name|phone|telefone|celular|e.?mail|cpf|cnpj|whats|endere|address|token|senha|password|url|link|cep)';
  res jsonb;
begin
  with
  st as (
    select s.id, s.name::text etapa, s.position, coalesce(s.is_won, false) is_won, coalesce(s.is_lost, false) is_lost,
      p.id pipeline_id, p.name::text funil, p.position p_pos
    from public.pipeline_stages s
    join public.pipelines p on p.id = s.pipeline_id and p.organization_id = s.organization_id
    where s.organization_id = p_org
  ),
  l as (
    select ld.id, ld.created_at, ld.converted_at, ld.value, ld.city, ld.state, ld.metadata, ld.next_action, ld.next_action_at,
      ld.last_contact_at, ld.stage_entered_at, coalesce(ld.assignee_id, ld.owner_id) resp,
      coalesce(nullif(btrim(ld.utm_source), ''), nullif(btrim(ld.source), ''), 'sem origem') origem,
      nullif(btrim(ld.utm_campaign), '') campanha,
      st.funil, st.etapa, st.position s_pos, st.p_pos,
      case when ld.converted_client_id is not null or st.is_won then 'ganho' when st.is_lost then 'perdido' else 'aberto' end sit,
      case lower(btrim(coalesce(ld.lead_classification, '')))
        when 'hot' then 'quente' when 'quente' then 'quente' when 'warm' then 'morno' when 'morno' then 'morno'
        when 'cold' then 'frio' when 'frio' then 'frio' when 'nutrition' then 'nutricao' when 'nutricao' then 'nutricao' when 'nutrição' then 'nutricao'
        else coalesce(case when lower(btrim(coalesce(ld.temperature::text, ''))) in ('quente','morno','frio') then lower(btrim(ld.temperature::text)) end, 'sem')
      end temp
    from public.leads ld
    left join st on st.id = ld.stage_id
    where ld.organization_id = p_org
  ),
  -- primeiro registro da equipe no lead (anotação ou agendamento)
  toque as (
    select x.lead_id, min(x.t) t from (
      select n.lead_id, n.created_at t from public.lead_notes n join l on l.id = n.lead_id
      union all
      select k.lead_id, k.created_at from public.lead_tasks k join l on l.id = k.lead_id
    ) x group by x.lead_id
  ),
  -- respostas: metadata.respostas (lista ou objeto), campos soltos da metadata, Kommo e formulários do Core
  bruto as (
    select l.id lead_id, coalesce(r->>'key', r->>'campo', r->>'pergunta', r->>'label') k,
      coalesce(r->>'pergunta', r->>'label', r->>'campo') rot, coalesce(r->>'resposta', r->>'value', r->>'valor') v, 2 pri
    from l, jsonb_array_elements(case when jsonb_typeof(l.metadata->'respostas') = 'array' then l.metadata->'respostas' else '[]' end) r
    where jsonb_typeof(r) = 'object'
    union all
    select l.id, e.key, null, e.value #>> '{}', 2
    from l, jsonb_each(case when jsonb_typeof(l.metadata->'respostas') = 'object' then l.metadata->'respostas' else '{}' end) e
    where jsonb_typeof(e.value) in ('string','number','boolean')
    union all
    select l.id, e.key, null, e.value #>> '{}', 3
    from l, jsonb_each(case when jsonb_typeof(l.metadata) = 'object' then l.metadata else '{}' end) e
    where jsonb_typeof(e.value) in ('string','number','boolean')
    union all
    select l.id, e.key, null, e.value #>> '{}', 4
    from l, jsonb_each(case when jsonb_typeof(l.metadata->'kommo_campos_lead') = 'object' then l.metadata->'kommo_campos_lead' else '{}' end) e
    where jsonb_typeof(e.value) in ('string','number','boolean')
    union all
    select f.lead_id, e.key, null,
      case when jsonb_typeof(e.value) = 'array' then (select string_agg(a #>> '{}', ', ') from jsonb_array_elements(e.value) a) else e.value #>> '{}' end, 1
    from public.lead_form_submissions f join l on l.id = f.lead_id,
      jsonb_each(case when jsonb_typeof(f.answers) = 'object' then f.answers else '{}' end) e
    where f.organization_id = p_org and jsonb_typeof(e.value) in ('string','number','boolean','array')
  ),
  resp1 as (
    select b.lead_id, b.k, b.rot, btrim(b.v) v, b.pri,
      regexp_replace(translate(lower(b.k), acentos, sem), '[^a-z0-9]', '', 'g') nk
    from bruto b
    where b.k is not null and nullif(btrim(coalesce(b.v, '')), '') is not null and length(b.v) <= 300
  ),
  rotulos as (
    select regexp_replace(translate(lower(a.field_key), acentos, sem), '[^a-z0-9]', '', 'g') nk, a.label::text label, a.options
    from public.lead_answer_labels a where a.organization_id = p_org
  ),
  resp as (
    select distinct on (r.lead_id, r.nk) r.lead_id, r.nk,
      left(regexp_replace(coalesce(rt.label, r.rot, initcap(replace(regexp_replace(r.k, '^\*_?', ''), '_', ' '))), '<[^>]+>', '', 'g'), 120) pergunta,
      left(coalesce(case when jsonb_typeof(rt.options) = 'object' then rt.options->>r.v end,
        case when r.v ~ '^[a-z0-9_*]+$' and position('_' in r.v) > 0 then initcap(replace(regexp_replace(r.v, '^\*_?', ''), '_', ' ')) end,
        r.v), 80) resposta
    from resp1 r left join rotulos rt on rt.nk = r.nk
    where r.nk !~ pular and r.k !~* privado and coalesce(rt.label, r.rot, '') !~* privado
      and r.v !~* '@|https?://' and r.v !~ '\d{8,}'
    order by r.lead_id, r.nk, r.pri
  ),
  perguntas as (
    select r.nk, min(r.pergunta) pergunta, count(distinct r.lead_id) n, count(distinct r.resposta) nv
    from resp r group by r.nk having count(distinct r.lead_id) >= 5
  ),
  perguntas_ok as (
    -- pergunta de múltipla escolha: poucas respostas diferentes em relação a quem respondeu
    select * from perguntas p where p.nv <= 25 or p.nv * 3 <= p.n
    order by p.n desc limit 30
  ),
  respostas_agg as (
    select r.nk, r.resposta, count(*) qtd,
      count(*) filter (where l.sit = 'ganho') ganhos, count(*) filter (where l.sit = 'perdido') perdidos,
      count(*) filter (where l.temp = 'quente') quentes,
      row_number() over (partition by r.nk order by count(*) desc) rk
    from resp r join perguntas_ok q on q.nk = r.nk join l on l.id = r.lead_id
    group by r.nk, r.resposta
  )
  select jsonb_build_object(
    'gerado_em', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
    'resumo', (select jsonb_build_object(
        'leads', count(*), 'abertos', count(*) filter (where sit = 'aberto'),
        'ganhos', count(*) filter (where sit = 'ganho'), 'perdidos', count(*) filter (where sit = 'perdido'),
        'conversao_pct', round(100.0 * count(*) filter (where sit = 'ganho') / nullif(count(*) filter (where sit <> 'aberto'), 0), 1),
        'valor_aberto', round(coalesce(sum(value) filter (where sit = 'aberto'), 0)::numeric, 2),
        'valor_ganho', round(coalesce(sum(value) filter (where sit = 'ganho'), 0)::numeric, 2),
        'dias_medios_ate_ganho', round(avg(extract(epoch from (coalesce(converted_at, stage_entered_at) - created_at)) / 86400)
            filter (where sit = 'ganho' and coalesce(converted_at, stage_entered_at) > created_at)::numeric, 1),
        'entraram_30_dias', count(*) filter (where created_at >= now() - interval '30 days'),
        'entraram_90_dias', count(*) filter (where created_at >= now() - interval '90 days'),
        'sem_classificacao', count(*) filter (where temp = 'sem'),
        'sem_origem', count(*) filter (where origem = 'sem origem'),
        'abertos_sem_proxima_acao', count(*) filter (where sit = 'aberto' and nullif(btrim(next_action), '') is null and next_action_at is null),
        'abertos_acao_vencida', count(*) filter (where sit = 'aberto' and next_action_at < now()),
        'abertos_sem_contato_15_dias', count(*) filter (where sit = 'aberto' and coalesce(last_contact_at, created_at) < now() - interval '15 days'))
      from l),
    'funil', (select coalesce(jsonb_agg(to_jsonb(x) - 'p_pos' - 's_pos' order by x.p_pos nulls last, x.funil, x.s_pos nulls last), '[]') from (
        select funil, etapa, min(p_pos) p_pos, min(s_pos) s_pos, count(*) abertos,
          round(coalesce(sum(value), 0)::numeric, 2) valor,
          round(avg(extract(epoch from (now() - coalesce(stage_entered_at, created_at))) / 86400)::numeric, 1) dias_medios_na_etapa,
          count(*) filter (where next_action_at < now()) acao_vencida,
          count(*) filter (where nullif(btrim(next_action), '') is null and next_action_at is null) sem_proxima_acao,
          count(*) filter (where temp = 'quente') quentes
        from l where sit = 'aberto' and etapa is not null group by funil, etapa) x),
    'evolucao_mensal', (select coalesce(jsonb_agg(jsonb_build_object('mes', to_char(m, 'MM/YYYY'),
          'entradas', (select count(*) from l where date_trunc('month', created_at at time zone 'America/Sao_Paulo') = m),
          'ganhos', (select count(*) from l where sit = 'ganho' and date_trunc('month', coalesce(converted_at, stage_entered_at, created_at) at time zone 'America/Sao_Paulo') = m),
          'perdidos', (select count(*) from l where sit = 'perdido' and date_trunc('month', coalesce(stage_entered_at, created_at) at time zone 'America/Sao_Paulo') = m)) order by m), '[]')
        from generate_series(date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '11 months',
                             date_trunc('month', now() at time zone 'America/Sao_Paulo'), interval '1 month') m),
    'origens', (select coalesce(jsonb_agg(x), '[]') from (
        select origem, count(*) leads, count(*) filter (where sit = 'ganho') ganhos, count(*) filter (where sit = 'perdido') perdidos,
          count(*) filter (where temp = 'quente') quentes,
          round(100.0 * count(*) filter (where sit = 'ganho') / nullif(count(*) filter (where sit <> 'aberto'), 0), 1) conversao_pct
        from l group by origem order by count(*) desc limit 15) x),
    'campanhas', (select coalesce(jsonb_agg(x), '[]') from (
        select left(campanha, 80) campanha, count(*) leads, count(*) filter (where sit = 'ganho') ganhos,
          count(*) filter (where temp = 'quente') quentes, count(*) filter (where created_at >= now() - interval '30 days') ultimos_30_dias
        from l where campanha is not null group by campanha order by count(*) desc limit 15) x),
    'classificacao', (select coalesce(jsonb_agg(x), '[]') from (
        select temp classificacao, count(*) leads, count(*) filter (where sit = 'aberto') abertos,
          count(*) filter (where sit = 'ganho') ganhos, count(*) filter (where sit = 'perdido') perdidos,
          round(100.0 * count(*) filter (where sit = 'ganho') / nullif(count(*) filter (where sit <> 'aberto'), 0), 1) conversao_pct
        from l group by temp order by count(*) desc) x),
    'respostas_formulario', (select coalesce(jsonb_agg(jsonb_build_object('pergunta', q.pergunta, 'responderam', q.n,
          'respostas', (select jsonb_agg(jsonb_build_object('resposta', a.resposta, 'qtd', a.qtd, 'ganhos', a.ganhos,
                'perdidos', a.perdidos, 'quentes', a.quentes,
                'conversao_pct', round(100.0 * a.ganhos / nullif(a.ganhos + a.perdidos, 0), 1)) order by a.qtd desc)
            from respostas_agg a where a.nk = q.nk and a.rk <= 8)) order by q.n desc), '[]')
        from perguntas_ok q),
    'primeiro_atendimento', (select jsonb_build_object(
        'leads_com_registro', count(t.t), 'leads_sem_registro', count(*) - count(t.t),
        'horas_mediana', round((percentile_cont(0.5) within group (order by extract(epoch from (t.t - l.created_at)) / 3600)
            filter (where t.t >= l.created_at))::numeric, 1),
        'no_mesmo_dia_pct', round(100.0 * count(*) filter (where t.t >= l.created_at and t.t < l.created_at + interval '1 day') / nullif(count(t.t), 0), 1))
      from l left join toque t on t.lead_id = l.id where l.created_at >= now() - interval '180 days'),
    'tarefas', (select jsonb_build_object(
        'abertas', count(*) filter (where not k.done), 'vencidas', count(*) filter (where not k.done and k.due_at < now()),
        'concluidas_30_dias', count(*) filter (where k.done and k.completed_at >= now() - interval '30 days'),
        'criadas_30_dias', count(*) filter (where k.created_at >= now() - interval '30 days'),
        'por_tipo', (select coalesce(jsonb_object_agg(coalesce(kind, 'outro'), n), '{}') from (
            select k2.kind, count(*) n from public.lead_tasks k2 join l on l.id = k2.lead_id where not k2.done group by k2.kind) z))
      from public.lead_tasks k join l on l.id = k.lead_id),
    'anotacoes', (select jsonb_build_object('total', count(*), 'ultimos_30_dias', count(*) filter (where n.created_at >= now() - interval '30 days'),
        'leads_com_anotacao', count(distinct n.lead_id))
      from public.lead_notes n join l on l.id = n.lead_id),
    'responsaveis', (select coalesce(jsonb_agg(x), '[]') from (
        select coalesce(pr.full_name, 'sem responsável') responsavel, count(*) leads, count(*) filter (where l.sit = 'aberto') abertos,
          count(*) filter (where l.sit = 'ganho') ganhos, count(*) filter (where l.sit = 'aberto' and l.next_action_at < now()) acao_vencida
        from l left join public.profiles pr on pr.id = l.resp group by pr.full_name order by count(*) desc limit 12) x),
    'cidades', (select coalesce(jsonb_agg(x), '[]') from (
        select concat_ws('/', nullif(btrim(city), ''), nullif(upper(btrim(state)), '')) local, count(*) leads,
          count(*) filter (where sit = 'ganho') ganhos, count(*) filter (where temp = 'quente') quentes
        from l where nullif(btrim(coalesce(city, state, '')), '') is not null
        group by 1 order by count(*) desc limit 12) x)
  ) into res;
  return res;
end $$;
revoke all on function public.core_ai_knowledge_snapshot(uuid) from public, anon;
grant execute on function public.core_ai_knowledge_snapshot(uuid) to authenticated;

-- Conferência (só números): select jsonb_pretty(public.core_ai_knowledge_snapshot('bb176c8f-59db-4d67-89ba-9ef29767ae29') -> 'resumo');
