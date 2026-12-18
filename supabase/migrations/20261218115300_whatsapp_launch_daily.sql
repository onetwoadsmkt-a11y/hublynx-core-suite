create table public.core_whatsapp_launch_views (
 user_id uuid not null references auth.users(id) on delete cascade,
 shown_on date not null,
 primary key(user_id,shown_on)
);
alter table public.core_whatsapp_launch_views enable row level security;
revoke all on public.core_whatsapp_launch_views from public,anon,authenticated;
create function public.core_claim_wa_launch(p_org uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); today_br date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if viewer is null or today_br not in ('2026-12-18','2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-04','2027-01-05','2027-01-06','2027-01-07','2027-01-08','2027-01-11') then return false; end if;
  if not exists (
    select 1 from public.organization_members u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.core_whatsapp w on w.organization_id=o.id and w.configured
    join public.organization_modules om on om.organization_id=o.id and om.enabled
    join public.modules m on m.id=om.module_id and m.code='atendimento' and m.active
    where u.user_id=viewer and u.organization_id=p_org and u.status='active'
      and (u.role='org_admin' or (u.role='user' and exists(select 1 from public.user_module_permissions p where p.user_id=viewer and p.organization_id=p_org and p.module_id=m.id and p.can_access)))
  ) then return false; end if;
  insert into public.core_whatsapp_launch_views values(viewer,today_br) on conflict do nothing;
  return found;
end $$;
revoke all on function public.core_claim_wa_launch(uuid) from public,anon;
grant execute on function public.core_claim_wa_launch(uuid) to authenticated;