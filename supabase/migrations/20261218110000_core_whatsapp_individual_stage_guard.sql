-- Only trusted server code can reserve an individual delivery. Never enqueue a blocked attempt.
create table public.core_wa_stage_sends (
 organization_id uuid not null references public.core_whatsapp(organization_id) on delete cascade,
 lead_id uuid not null references public.leads(id) on delete cascade,
 stage_id uuid not null, entered_at timestamptz not null,
 reserved_at timestamptz not null default clock_timestamp(),
 primary key(organization_id,lead_id,stage_id,entered_at)
);
create index core_wa_stage_recent on public.core_wa_stage_sends(organization_id,reserved_at desc);
alter table public.core_wa_stage_sends enable row level security;
revoke all on public.core_wa_stage_sends from anon,authenticated,public;
grant select,insert,delete on public.core_wa_stage_sends to service_role;
create function public.core_wa_stage_reserve(p_org uuid,p_run uuid,p_lead uuid,p_stage uuid,p_pass timestamptz,p_phone text,p_action text)
returns text language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.core_whatsapp where organization_id=p_org and configured for update;
  if not found then return 'unconfigured'; end if;
  if not exists (
    select 1 from public.automation_runs r
    join public.pipeline_automations a on a.id=r.automation_id and a.organization_id=p_org
    join public.pipeline_stages s on s.id=a.stage_id and s.organization_id=p_org and s.pipeline_id=a.pipeline_id
    join public.leads l on l.id=r.lead_id and l.organization_id=p_org and l.stage_id=s.id
    join public.organizations o on o.id=p_org and o.status='active'
    join public.organization_members u on u.user_id=a.owner_id and u.organization_id=p_org and u.status='active'
    where r.id=p_run and r.organization_id=p_org and r.status='running' and r.lead_id=p_lead
      and s.id=p_stage and l.stage_entered_at=p_pass and l.phone=p_phone
      and r.run_key::timestamptz=p_pass and p_pass between now()-interval '2 minutes' and now()
      and a.active and a.trigger->>'type' in ('on_enter','on_enter_with_tag')
      and (select count(*) from jsonb_array_elements(a.actions) v where v->>'type'='send_whatsapp')=1
      and a.actions @> jsonb_build_array(jsonb_build_object('type','send_whatsapp','text',p_action))
      and u.role in ('org_admin','user')
      and 2=(select count(distinct m.code) from public.modules m
        join public.organization_modules om on om.module_id=m.id and om.organization_id=p_org and om.enabled
        where m.active and m.code in ('atendimento','crm') and (u.role='org_admin' or exists(
          select 1 from public.user_module_permissions up where up.user_id=u.user_id and up.organization_id=p_org and up.module_id=m.id and up.can_access)))
  ) then return 'invalid'; end if;
  if exists(select 1 from public.core_wa_stage_sends where organization_id=p_org and reserved_at>clock_timestamp()-interval '60 seconds')
     or (select count(*) from public.core_wa_stage_sends where organization_id=p_org and reserved_at>clock_timestamp()-interval '1 hour')>=10
     then return 'limited'; end if;
  insert into public.core_wa_stage_sends(organization_id,lead_id,stage_id,entered_at)
    values(p_org,p_lead,p_stage,p_pass) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  return 'ok';
end $$;
revoke all on function public.core_wa_stage_reserve(uuid,uuid,uuid,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.core_wa_stage_reserve(uuid,uuid,uuid,uuid,timestamptz,text,text) to service_role;