create table public.core_whatsapp (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 instance text not null unique check(instance ~ '^[a-zA-Z0-9_-]{1,64}$'),
 configured boolean not null default false,
 enabled boolean not null default false,
 starts_at timestamptz, ends_at timestamptz,
 message text not null default '', last_event timestamptz, last_sent timestamptz, last_error timestamptz,
 check(not enabled or (configured and starts_at is not null and ends_at is not null and ends_at>starts_at and length(trim(message)) between 1 and 1500))
);
create table public.core_whatsapp_replies (
 organization_id uuid references public.core_whatsapp(organization_id) on delete cascade,
 contact_hash text not null, claimed_at timestamptz not null, primary key(organization_id,contact_hash)
);
alter table public.core_whatsapp enable row level security;
alter table public.core_whatsapp_replies enable row level security;
revoke all on public.core_whatsapp,public.core_whatsapp_replies from anon,authenticated,public;
grant select,insert,update,delete on public.core_whatsapp,public.core_whatsapp_replies to service_role;

create function public.core_wa_vault(org uuid, replacement text default null) returns text
language plpgsql security definer set search_path='' as $$
declare k uuid; n text:='wa.instance.'||org::text;
begin
 perform 1 from public.core_whatsapp where organization_id=org for update;
 if not found then raise exception 'Instância ausente'; end if;
 select id into k from vault.secrets where name=n;
 if replacement is not null then
  if k is null then perform vault.create_secret(replacement,n);
  else perform vault.update_secret(k,replacement); end if;
  update public.core_whatsapp set configured=true, enabled=false where organization_id=org;
  return null;
 end if;
 return (select decrypted_secret from vault.decrypted_secrets where id=k);
end $$;
create function public.core_wa_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from vault.secrets where name='wa.instance.'||old.organization_id::text;
 return old;
end $$;
create trigger core_wa_cleanup after delete on public.core_whatsapp for each row execute function public.core_wa_cleanup();

create function public.core_wa_claim(org uuid, contact text, expected_message text) returns boolean
language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.core_whatsapp where organization_id=org and enabled and now()>=starts_at and now()<ends_at and message=expected_message) then return false; end if;
 delete from public.core_whatsapp_replies where organization_id=org and claimed_at<now()-interval '48 hours';
 insert into public.core_whatsapp_replies values(org,contact,now())
 on conflict(organization_id,contact_hash) do update set claimed_at=excluded.claimed_at
 where public.core_whatsapp_replies.claimed_at<=now()-interval '24 hours';
 return found;
end $$;
revoke all on function public.core_wa_cleanup(),public.core_wa_vault(uuid,text),public.core_wa_claim(uuid,text,text) from anon,authenticated,public;
grant execute on function public.core_wa_vault(uuid,text),public.core_wa_claim(uuid,text,text) to service_role;
insert into public.core_whatsapp(organization_id,instance)
select id,'valesafe-expansao' from public.organizations where id='bb176c8f-59db-4d67-89ba-9ef29767ae29' and name='Valesafe Expansão';