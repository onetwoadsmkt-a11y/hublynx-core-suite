create table public.core_packages(
 organization_id uuid primary key references public.organizations on delete cascade,
 config jsonb not null, monthly numeric(12,2) not null, revision integer not null default 1, updated_at timestamptz not null default now()
);
create table public.core_sales_flows(
 organization_id uuid references public.organizations on delete cascade, keyword text not null, answer text not null,
 primary key(organization_id,keyword),check(length(keyword) between 1 and 70 and length(answer) between 1 and 1000)
);
create table public.core_bot_receipts(organization_id uuid references public.organizations on delete cascade, contact text, last_id text, sent timestamptz default now(),primary key(organization_id,contact));
create table public.core_package_history(organization_id uuid references public.organizations on delete cascade, revision int,actor uuid,config jsonb,monthly numeric,created_at timestamptz default now(),primary key(organization_id,revision));
create table public.core_package_pending(organization_id uuid primary key references public.organizations on delete cascade, actor uuid, config jsonb, revision int,monthly numeric,created_at timestamptz default now());
alter table public.core_packages enable row level security;
revoke all on public.core_packages from public,anon,authenticated;
grant all on public.core_packages to service_role;
alter table public.core_sales_flows enable row level security;
revoke all on public.core_sales_flows from public,anon,authenticated;
grant all on public.core_sales_flows to service_role;
alter table public.core_bot_receipts enable row level security;
revoke all on public.core_bot_receipts from public,anon,authenticated;
grant all on public.core_bot_receipts to service_role;
alter table public.core_package_history enable row level security;
revoke all on public.core_package_history from public,anon,authenticated;
grant all on public.core_package_history to service_role;
alter table public.core_package_pending enable row level security;
revoke all on public.core_package_pending from public,anon,authenticated;
grant all on public.core_package_pending to service_role;
alter table public.billing_checkouts add column core_amount numeric,add column core_revision int;
alter table public.billing_events add column core_amount numeric;
create function public.core_pack_usage(org uuid) returns jsonb language sql security invoker set search_path=public,pg_temp as $$
 with people as (
 select m.role, m.role='user' and exists(select from user_module_permissions p join modules md on p.module_id=md.id where p.organization_id=org and p.user_id=m.user_id and p.can_access and md.code='projects')
 and not exists(select from user_module_permissions p join modules md on p.module_id=md.id where p.organization_id=org and p.user_id=m.user_id and p.can_access and md.code='crm') as executor
 from organization_members m where organization_id=org and status='active')
 select jsonb_build_object(
 'full',(select count(*) from people where role<>'guest' and not executor),
 'executors',(select count(*) from people where executor),
 'guests',(select count(*) from people where role='guest'),
 'projects',(select count(*) from projects where organization_id=org and status::text not in ('concluido','cancelado','arquivado')),
 'forms',(select count(*) from forms where organization_id=org and status::text='publicado')+(select count(*) from lead_forms where organization_id=org and status='active'),
 'funnels',(select count(*) from pipelines where organization_id=org),
 'rules',(select count(*) from pipeline_automations where organization_id=org and active),
 'bots',(select count(*) from core_sales_flows where organization_id=org),
 'bytes',(select coalesce(sum(size_bytes),0) from files where organization_id=org)+(select coalesce(sum(size),0) from task_attachments where organization_id=org and deleted_at is null),
 'ai',(select coalesce(sum(units),0) from ai_usage where organization_id=org and created_at>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
 );
$$;
create function public.core_pack_check(org uuid,c jsonb) returns void language plpgsql set search_path=public,pg_temp as $$
declare u jsonb:=core_pack_usage(org); k text;
begin
 foreach k in array array['full','executors','guests','projects','forms','funnels','rules','bots','bytes','ai'] loop
 if (u->>k)::bigint>coalesce((c->>k)::bigint,-1) then
 raise exception 'Limite de % excedido. Em uso: %. Ajuste a assinatura ou reduza o uso.',case k when 'full' then 'usuários completos' when 'executors' then 'executores' when 'guests' then 'convidados' when 'projects' then 'projetos ativos' when 'forms' then 'formulários publicados' when 'funnels' then 'funis' when 'rules' then 'automações' when 'bots' then 'fluxos do Sales Bot' when 'ai' then 'análises deste mês' else 'armazenamento em bytes' end,u->>k;
 end if;end loop;
end $$;
create function public.core_pack_guard() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare c jsonb;
begin
 if new.organization_id is null then return new;end if;
 select config into c from core_packages where organization_id=new.organization_id for update;
 if found then perform core_pack_check(new.organization_id,c);end if;
 return new;
end $$;
create constraint trigger core_pack_limits after insert or update on public.projects deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.forms deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.lead_forms deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.pipelines deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.pipeline_automations deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.files deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.task_attachments deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.ai_usage deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.organization_members deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.user_module_permissions deferrable initially deferred for each row execute function public.core_pack_guard();
create constraint trigger core_pack_limits after insert or update on public.core_sales_flows deferrable initially deferred for each row execute function public.core_pack_guard();
create function public.core_checkout_guard() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare p core_packages;
begin
 perform 1 from organizations where id=new.organization_id for update;
 select * into p from core_packages where organization_id=new.organization_id;
 if found then
 if new.core_revision is distinct from p.revision or new.cycle<>'mensal' or new.core_amount is distinct from p.monthly then raise exception 'Reveja o plano antes de pagar.';end if;
 elsif new.core_revision is not null then raise exception 'Plano inválido.';end if;
 return new;
end $$;
create trigger core_check_price before insert on public.billing_checkouts for each row execute function public.core_checkout_guard();
create function public.core_configure_pack(org uuid,actor_id uuid,desired jsonb,expected int,amount numeric,finish boolean default false) returns text language plpgsql set search_path=public,pg_temp as $$
declare prev core_packages; sub subscriptions; phase text; row_pending core_package_pending; basic boolean:=desired->>'tier'='basic'; checkout billing_checkouts;
begin
 select status into phase from organizations where id=org for update;
 if phase is null or phase not in ('active','trial') or not exists(select from organization_members where organization_id=org and user_id=actor_id and status='active' and role='org_admin') then raise exception 'Apenas administradores da empresa podem alterar o plano.';end if;
 if exists(select 1 from public.platform_admins where user_id=actor_id) then raise exception 'Saia do suporte e use a conta administradora do assinante.';end if;
 select * into prev from core_packages where organization_id=org for update;
 if coalesce(prev.revision,0)<>expected then raise exception 'Plano alterado. Atualize para revisar.'; end if;
 select * into sub from subscriptions where organization_id=org order by updated_at desc limit 1 for update;
 select * into checkout from billing_checkouts where organization_id=org order by created_at desc limit 1 for update;
 if checkout.organization_id is not null and (checkout.state<>'linked' or checkout.cycle<>'mensal' or (checkout.environment='production' and (sub.asaas_subscription_id is distinct from checkout.subscription_id or sub.billing_status is distinct from 'ativo'))) then raise exception 'Conclua a cobrança atual antes de ajustar o plano.';end if;
 if sub.asaas_subscription_id is not null and checkout.subscription_id is distinct from sub.asaas_subscription_id then raise exception 'Vínculo de pagamento inconsistente.';end if;
 if desired->>'tier' not in ('basic','advanced','pro') or amount is null or amount<99.90 then raise exception 'Plano inválido.'; end if;
 perform core_pack_check(org,desired);
 select * into row_pending from core_package_pending where organization_id=org for update;
 if checkout.subscription_id is not null then
 if row_pending.organization_id is not null and (row_pending.config<>desired or row_pending.monthly<>amount or row_pending.actor<>actor_id or row_pending.revision<>expected) then raise exception 'Retome primeiro a alteração pendente.';end if;
 if not finish then
 insert into core_package_pending(organization_id,actor,config,revision,monthly) values(org,actor_id,desired,expected,amount) on conflict do nothing;
 return 'sync';
 end if;
 if row_pending.organization_id is null then raise exception 'Alteração não iniciada.'; end if;
 update billing_checkouts set core_amount=amount,core_revision=expected+1 where organization_id=org and subscription_id=checkout.subscription_id;
 delete from core_package_pending where organization_id=org;
 end if;
 insert into core_packages(organization_id,config,monthly,revision) values(org,desired,amount,expected+1)
 on conflict(organization_id) do update set config=excluded.config,monthly=excluded.monthly,revision=excluded.revision,updated_at=now();
 insert into core_package_history(organization_id,revision,actor,config,monthly) values(org,expected+1,actor_id,desired,amount);
 insert into organization_modules(organization_id,module_id,enabled)
 select org,id,code not in ('projects','core_ai') or not basic from modules where active and code in ('crm','tasks','forms','atendimento','projects','core_ai')
 on conflict(organization_id,module_id) do update set enabled=excluded.enabled;
 insert into org_ai_plans(organization_id,monthly_quota,price_monthly,active,updated_at)
 values(org,(desired->>'ai')::int,(desired->>'aiPrice')::numeric,not basic,now())
 on conflict(organization_id) do update set active=excluded.active,monthly_quota=excluded.monthly_quota,price_monthly=excluded.price_monthly,updated_at=now();
 update organizations set contracted_users=(desired->>'full')::int+(desired->>'executors')::int where id=org;
 if sub.id is not null then
 update subscriptions set plan=case when phase='trial' then plan else desired->>'tier' end,price_monthly=amount,monthly_price=amount,total_users=(desired->>'full')::int+(desired->>'executors')::int,updated_at=now() where id=sub.id;
 end if;
 return 'ok';
end $$;
create function public.core_sales_reply(org uuid,who text,mid text,word text) returns text language plpgsql set search_path=public,pg_temp as $$
declare response text;
begin
 select f.answer into response from core_sales_flows f join core_packages c using(organization_id) where f.organization_id=org and (c.config->>'bots')::int>0 and f.keyword=lower(btrim(word));
 if not found then return null;end if;
 insert into core_bot_receipts(organization_id,contact,last_id) values(org,who,mid)
 on conflict(organization_id,contact) do update set sent=now(),last_id=excluded.last_id where core_bot_receipts.last_id<>mid and core_bot_receipts.sent<now()-interval '1 minute';
 if found then return response;end if;return null;
end $$;
revoke all on function public.core_pack_usage(uuid) from public,anon,authenticated;
grant execute on function public.core_pack_usage(uuid) to service_role;
revoke all on function public.core_pack_check(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.core_pack_check(uuid,jsonb) to service_role;
revoke all on function public.core_pack_guard() from public,anon,authenticated;
grant execute on function public.core_pack_guard() to service_role;
revoke all on function public.core_checkout_guard() from public,anon,authenticated;
grant execute on function public.core_checkout_guard() to service_role;
revoke all on function public.core_configure_pack(uuid,uuid,jsonb,int,numeric,boolean) from public,anon,authenticated;
grant execute on function public.core_configure_pack(uuid,uuid,jsonb,int,numeric,boolean) to service_role;
revoke all on function public.core_sales_reply(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.core_sales_reply(uuid,text,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.core_asaas_event(p_env text, p_event_id text, p_event text, p_sub text, p_customer text, p_payment text, p_due date, p_amount numeric)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c public.billing_checkouts%rowtype;
  s public.subscriptions%rowtype;
  paid boolean := p_event in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED');
  ending boolean := p_event in ('SUBSCRIPTION_DELETED','SUBSCRIPTION_INACTIVATED');
begin
  if p_event not in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_CREATED','PAYMENT_UPDATED','SUBSCRIPTION_DELETED','SUBSCRIPTION_INACTIVATED')
    then return 'ignored'; end if;
  select * into c from public.billing_checkouts where subscription_id=p_sub and environment=p_env for update;
  if not found then return 'unknown'; end if;
  if c.state <> 'linked' then return 'retry'; end if;
  if c.customer_id is distinct from p_customer or p_customer is null then return 'mismatch'; end if;
  if not ending and (p_due is null or p_payment is null or p_amount is distinct from
      coalesce((select b.core_amount from public.billing_events b where b.organization_id=c.organization_id and b.asaas_subscription_id=p_sub and b.payment_id=p_payment and b.core_amount is not null limit 1),c.core_amount,case when c.cycle='mensal' then 169.90 else 1699 end)) then return 'mismatch'; end if;
  insert into public.billing_events(event_id,event,organization_id,asaas_subscription_id,payment_id,due_date,core_amount)
    values(p_event_id,p_event,c.organization_id,p_sub,p_payment,p_due,p_amount) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  if p_env='sandbox' then return 'sandbox'; end if;
  select * into s from public.subscriptions where organization_id=c.organization_id
    and asaas_subscription_id=p_sub and asaas_customer_id=p_customer and billing_cycle=c.cycle for update;
  if not found then raise exception 'Subscription link missing'; end if;
  if ending then
    update public.subscriptions set billing_status='cancelado' where id=s.id;
  elsif s.billing_status='cancelado' or p_due<s.billing_last_due or
        (p_due=s.billing_last_due and s.billing_status='ativo') then return 'stale';
  elsif paid then
    update public.subscriptions set billing_status='ativo', status='ativo', plan=coalesce((select config->>'tier' from public.core_packages where organization_id=c.organization_id),'core_'||c.cycle),
      price_monthly=coalesce(c.core_amount,case when c.cycle='mensal' then 169.90 else 141.58 end),
      last_payment_at=now(),billing_last_due=p_due,
      current_period_end=(p_due+case when c.cycle='mensal' then interval '1 month' else interval '1 year' end)::date
      where id=s.id;
    update public.organizations set status='active' where id=c.organization_id and status='trial';
  elsif p_event='PAYMENT_OVERDUE' then
    update public.subscriptions set billing_status='atrasado',billing_last_due=p_due,
      current_period_end=coalesce(current_period_end,p_due) where id=s.id;
  end if;
  return 'ok';
end $function$
;
CREATE OR REPLACE FUNCTION public.core_apply_plan_change(p_org uuid, p_actor uuid, p_change jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
 op text:=p_change->>'action'; target_id uuid:=(p_change->>'member')::uuid;
 project uuid:=(p_change->>'project')::uuid; addr text:=lower(trim(p_change->>'email'));
 nm text; allowed text[]; quota int:=(p_change->>'quota')::int; actual int;
begin
 perform 1 from public.organizations where id=p_org and status in ('active','trial') for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role='org_admin' and status='active') then
 raise exception 'Apenas o administrador ativo da empresa pode alterar o plano.';end if;
 select array_agg(m.code) into allowed from public.modules m join public.organization_modules om on om.module_id=m.id where om.organization_id=p_org and m.active and om.enabled;
 if (select count(*) from public.organization_members where organization_id=p_org and status='active') is distinct from (p_change->>'count')::int
 or (select monthly_quota from public.org_ai_plans where organization_id=p_org) is distinct from (p_change->>'previousQuota')::int then
 raise exception 'O plano mudou. Atualize a página e revise os valores.'; end if;
 if exists(select from public.core_packages where organization_id=p_org) then
 if op='ai' then raise exception 'Ajuste a franquia no configurador do plano.'; end if;
 if op in ('full','project') and (select (public.core_pack_usage(p_org)->>(case when op='full' then 'full' else 'executors' end))::int >=(config->>(case when op='full' then 'full' else 'executors' end))::int from public.core_packages where organization_id=p_org) then raise exception 'Amplie as vagas antes de convidar.';end if;
 end if;
 if op='ai' then
  if not coalesce('core_ai'=any(allowed),false) or quota is null or quota<1 then raise exception 'Core AI indisponível.';end if;
  select coalesce(sum(units),0) into actual from public.ai_usage where organization_id=p_org and created_at>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  if actual>quota then raise exception 'O consumo do mês já ultrapassa essa franquia.';end if;
  insert into public.org_ai_plans(organization_id,monthly_quota,price_monthly,active,updated_at)
  values(p_org,quota,(p_change->>'price')::numeric,true,now())
  on conflict(organization_id) do update set monthly_quota=excluded.monthly_quota,price_monthly=excluded.price_monthly,active=true,updated_at=now();
 elsif op in ('full','project','link') then
  if op='full' and not coalesce('crm'=any(allowed),false) then raise exception 'O CRM não está habilitado no contrato.';end if;
  if op in ('project','link') then
   if not coalesce('projects'=any(allowed),false) or not exists(select from public.projects where id=project and organization_id=p_org and coalesce(status::text,'') not in ('concluido','cancelado','arquivado')) then raise exception 'Projeto indisponível nesta conta.';end if;
  else project:=null; end if;
  if op='link' then
   if not exists(select from public.organization_members om where om.organization_id=p_org and om.user_id=target_id and om.status='active' and (om.role='org_admin' or (om.role='user' and exists(select from public.user_module_permissions up join public.modules m on m.id=up.module_id where up.user_id=target_id and up.organization_id=p_org and up.can_access and m.code='projects')))) then raise exception 'Selecione um integrante com acesso a Projetos.';end if;
   select email into addr from auth.users where id=target_id;
  else
   if nullif(addr,'') is null then raise exception 'Informe um e-mail.';end if;
   select id into target_id from auth.users where lower(email)=addr and deleted_at is null and is_sso_user is not true;
   if target_id is null then return 'invite';end if;
   if exists(select from public.platform_admins where user_id=target_id) or exists(select from public.organization_members where organization_id=p_org and user_id=target_id) then raise exception 'Não foi possível adicionar este login. Verifique se já está na conta.';end if;
   insert into public.organization_members(organization_id,user_id,role,status) values(p_org,target_id,'user','active');
   insert into public.user_module_permissions(organization_id,user_id,module_id,can_access)
    select p_org,target_id,m.id,true from public.modules m where m.code=any(allowed) and (m.code in ('projects','tasks') or (op='full' and m.code in ('crm','forms','core_ai','atendimento')));
  end if;
  if project is not null then
   if exists(select from public.project_members pm where pm.project_id=project and pm.user_id=target_id) then raise exception 'Este usuário já tem um vínculo com o projeto.';end if;
   select full_name into nm from public.profiles where id=target_id;
   insert into public.project_members(organization_id,project_id,user_id,owner_id,name,email,access_role,status)
   values(p_org,project,target_id,p_actor,coalesce(nullif(nm,''),split_part(addr,'@',1)),addr,'executor','active');
  end if;
 else raise exception 'Alteração inválida.';end if;
 insert into public.core_plan_changes(organization_id,actor,action,member_id,project_id,previous_total,new_total,quota)
 values(p_org,p_actor,op,target_id,project,(p_change->>'before')::numeric,(p_change->>'after')::numeric,quota);
 return 'ok';
end $function$
;