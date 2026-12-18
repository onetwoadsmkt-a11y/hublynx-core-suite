create table public.core_wa_messages (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.core_whatsapp(organization_id) on delete cascade,
  phone text not null check(phone ~ '^[0-9]{8,15}$'),
  external_id text not null,
  sender_name text,
  outgoing boolean not null,
  body text not null,
  sent_at timestamptz not null,
  unique(organization_id,phone,external_id)
);
create index core_wa_history on public.core_wa_messages(organization_id,phone,sent_at desc,id desc);
create table public.core_wa_links (
  organization_id uuid not null references public.core_whatsapp(organization_id) on delete cascade,
  phone text not null check(phone ~ '^[0-9]{8,15}$'),
  lead_id uuid not null references public.leads(id) on delete cascade,
  primary key(organization_id,phone)
);
alter table public.core_wa_messages enable row level security;
alter table public.core_wa_links enable row level security;
revoke all on public.core_wa_messages,public.core_wa_links from public,anon,authenticated;
grant select,insert,update,delete on public.core_wa_messages,public.core_wa_links to service_role;
create function public.core_wa_inbox(org uuid,filter_text text,skip_rows int) returns table (
  phone text, contact text, preview text, outgoing boolean, sent_at timestamptz
) language sql stable security invoker set search_path='' as $$
  with latest as (
    select distinct on (m.phone) m.phone,m.body,m.outgoing,m.sent_at
    from public.core_wa_messages m where m.organization_id=org
    order by m.phone,m.sent_at desc,m.id desc
  )
  select t.phone,n.sender_name,left(t.body,110),t.outgoing,t.sent_at
  from latest t left join lateral (
    select m.sender_name from public.core_wa_messages m where m.organization_id=org and m.phone=t.phone and m.sender_name is not null
    order by m.sent_at desc,m.id desc limit 1
  ) n on true
  where filter_text='' or position(lower(filter_text) in lower(coalesce(n.sender_name,'')))>0
    or position(filter_text in t.phone)>0
  order by t.sent_at desc,t.phone limit 51 offset greatest(skip_rows,0)
$$;
revoke all on function public.core_wa_inbox(uuid,text,int) from public,anon,authenticated;
grant execute on function public.core_wa_inbox(uuid,text,int) to service_role;