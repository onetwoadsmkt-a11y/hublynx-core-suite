create table public.core_ai_lead_history (
 id uuid primary key default gen_random_uuid(),
 lead_id uuid not null references public.leads(id) on delete cascade,
 organization_id uuid not null,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 analysis text not null check(length(analysis) between 1 and 6000)
);
create index core_ai_recent on public.core_ai_lead_history(user_id,lead_id,created_at desc);
alter table public.core_ai_lead_history enable row level security;
revoke all on public.core_ai_lead_history from public, anon, authenticated;
grant select,delete on public.core_ai_lead_history to authenticated;
grant insert(lead_id,organization_id,analysis) on public.core_ai_lead_history to authenticated;
create policy own_lead_ai on public.core_ai_lead_history for all to authenticated
using (user_id=(select auth.uid()) and organization_id='bb176c8f-59db-4d67-89ba-9ef29767ae29' and exists (
 select 1 from public.leads l join public.pipeline_stages s on s.id=l.stage_id and s.organization_id=l.organization_id
 where l.id=core_ai_lead_history.lead_id and l.organization_id=core_ai_lead_history.organization_id
 and s.pipeline_id in ('6c8c2e79-48fc-408e-8a1d-80975663da75','43a68719-131b-46aa-8e9a-2cd6d0633379')
));