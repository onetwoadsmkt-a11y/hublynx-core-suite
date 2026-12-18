-- Single-use capability for the existing WhatsApp edge function. No scheduler or retries.
alter table public.core_wa_stage_sends
  add column ticket uuid,
  add column run_id uuid,
  add column phone_hash text,
  add column message_hash text;
create unique index core_wa_unique_ticket on public.core_wa_stage_sends(ticket) where ticket is not null;

create function public.core_wa_stage_prepare(p_org uuid,p_run uuid,p_lead uuid,p_stage uuid,p_pass timestamptz,p_phone text,p_action text,p_message text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare verdict text; key_id uuid:=gen_random_uuid();
begin
  if p_message is null or length(trim(p_message)) not between 1 and 4096 then return jsonb_build_object('status','invalid'); end if;
  verdict:=public.core_wa_stage_reserve(p_org,p_run,p_lead,p_stage,p_pass,p_phone,p_action);
  if verdict<>'ok' then return jsonb_build_object('status',verdict); end if;
  update public.core_wa_stage_sends set ticket=key_id,run_id=p_run,
    phone_hash=encode(sha256(convert_to(key_id::text||p_phone,'UTF8')),'hex'),message_hash=encode(sha256(convert_to(key_id::text||p_message,'UTF8')),'hex')
    where organization_id=p_org and lead_id=p_lead and stage_id=p_stage and entered_at=p_pass;
  return jsonb_build_object('status','ok','ticket',key_id);
end $$;

create function public.core_wa_stage_consume(p_ticket uuid,p_message text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  update public.core_wa_stage_sends q set ticket=null,phone_hash=null,message_hash=null
  from public.leads l,public.automation_runs r,public.pipeline_automations a
  where q.ticket=p_ticket and q.reserved_at>clock_timestamp()-interval '45 seconds'
    and l.id=q.lead_id and l.organization_id=q.organization_id
    and l.stage_id=q.stage_id and l.stage_entered_at=q.entered_at
    and q.phone_hash=encode(sha256(convert_to(p_ticket::text||l.phone,'UTF8')),'hex') and q.message_hash=encode(sha256(convert_to(p_ticket::text||p_message,'UTF8')),'hex')
    and r.id=q.run_id and r.status='running' and r.organization_id=q.organization_id
    and r.lead_id=l.id and a.id=r.automation_id and a.active
    and a.organization_id=q.organization_id and a.stage_id=q.stage_id
  returning jsonb_build_object('org',q.organization_id,'lead',q.lead_id,'phone',l.phone) into result;
  return result;
end $$;
revoke all on function public.core_wa_stage_prepare(uuid,uuid,uuid,uuid,timestamptz,text,text,text), public.core_wa_stage_consume(uuid,text) from public,anon,authenticated;
grant execute on function public.core_wa_stage_prepare(uuid,uuid,uuid,uuid,timestamptz,text,text,text), public.core_wa_stage_consume(uuid,text) to service_role;