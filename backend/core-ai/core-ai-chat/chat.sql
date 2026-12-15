-- Called only by the authenticated chat Edge Function with its server client.
create or replace function public.reserve_core_ai_chat(company uuid, actor uuid, channel text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare allowance integer; ticket uuid;
begin
 if channel not in ('free','lead','kanban') or not exists (
 select 1 from public.organizations o join public.organization_members a on a.organization_id=o.id
 join public.organization_modules om on om.organization_id=o.id join public.modules m on m.id=om.module_id
 where o.id=company and o.status='active' and a.user_id=actor and a.status='active'
 and a.role<>'guest' and m.code='core_ai' and om.enabled
 ) then raise exception 'access_denied'; end if;
 select monthly_quota into allowance from public.org_ai_plans where organization_id=company and active for update;
 if allowance is null then raise exception 'access_denied'; end if;
 if (select coalesce(sum(units),0) from public.ai_usage where organization_id=company
 and created_at >= (date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')) >= allowance
 then raise exception 'monthly_limit'; end if;
 insert into public.ai_usage(organization_id,user_id,feature,units) values(company,actor,'chat_'||channel,1) returning id into ticket;
 return ticket;
end $$;
revoke all on function public.reserve_core_ai_chat(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_core_ai_chat(uuid,uuid,text) to service_role;

-- Aggregate only open cards visible to this session, under the CRM's RLS.
create or replace function public.core_ai_board_snapshot()
returns table(funil text, etapa text, abertos bigint, sem_proxima_acao bigint, acao_vencida bigint, sete_dias_na_etapa bigint)
language sql stable security invoker set search_path = '' as $$
 select p.name::text,s.name::text,count(l.id),
 count(l.id) filter(where nullif(btrim(l.next_action),'') is null and l.next_action_at is null),
 count(l.id) filter(where l.next_action_at < now()),
 count(l.id) filter(where l.stage_entered_at <= now()-interval '7 days')
 from public.pipeline_stages s join public.pipelines p on p.id=s.pipeline_id and p.organization_id=s.organization_id
 left join public.leads l on l.stage_id=s.id and l.organization_id=s.organization_id and l.status='aberto'
 where s.organization_id='bb176c8f-59db-4d67-89ba-9ef29767ae29'
 and s.pipeline_id in ('6c8c2e79-48fc-408e-8a1d-80975663da75','43a68719-131b-46aa-8e9a-2cd6d0633379')
 and not s.is_won and not s.is_lost
 group by p.id,p.name,s.id,s.name,s.position order by p.name,s.position
$$;
revoke all on function public.core_ai_board_snapshot() from public,anon;
grant execute on function public.core_ai_board_snapshot() to authenticated;
