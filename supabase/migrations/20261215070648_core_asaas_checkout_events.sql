-- Cobrança Core. Preserva contratos manuais e não armazena CPF ou payloads do Asaas.
alter table public.subscriptions
  add column asaas_subscription_id text unique,
  add column asaas_customer_id text,
  add column billing_cycle text check (billing_cycle in ('mensal','anual')),
  add column billing_status text check (billing_status in ('pendente','ativo','atrasado','cancelado')),
  add column last_payment_at timestamptz,
  add column billing_last_due date;

create table public.billing_events (
  provider text not null default 'asaas',
  event_id text not null, event text not null,
  organization_id uuid, asaas_subscription_id text not null,
  payment_id text, due_date date, processed_at timestamptz not null default now(),
  primary key(provider,event_id)
);
create table public.billing_checkouts (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  created_at timestamptz not null default now(),
  environment text not null check (environment in ('sandbox','production')),
  cycle text not null check (cycle in ('mensal','anual')),
  customer_id text, subscription_id text unique,
  state text not null default 'creating' check (state in ('creating','linked','review'))
);
alter table public.billing_events enable row level security;
alter table public.billing_checkouts enable row level security;
revoke all on public.billing_events,public.billing_checkouts from public,anon,authenticated;
grant select,insert,update,delete on public.billing_events,public.billing_checkouts to service_role;

-- A gravação do evento e a mudança da assinatura são uma única transação.
create function public.core_asaas_event(
  p_env text, p_event_id text, p_event text, p_sub text, p_customer text,
  p_payment text, p_due date, p_amount numeric
) returns text language plpgsql security invoker set search_path='' as $$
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
      (case when c.cycle='mensal' then 169.90 else 1699 end)) then return 'mismatch'; end if;
  insert into public.billing_events(event_id,event,organization_id,asaas_subscription_id,payment_id,due_date)
    values(p_event_id,p_event,c.organization_id,p_sub,p_payment,p_due) on conflict do nothing;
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
    update public.subscriptions set billing_status='ativo', status='ativo', plan='core_'||c.cycle,
      price_monthly=case when c.cycle='mensal' then 169.90 else 141.58 end,
      last_payment_at=now(),billing_last_due=p_due,
      current_period_end=(p_due+case when c.cycle='mensal' then interval '1 month' else interval '1 year' end)::date
      where id=s.id;
    update public.organizations set status='active' where id=c.organization_id and status='trial';
  elsif p_event='PAYMENT_OVERDUE' then
    update public.subscriptions set billing_status='atrasado',billing_last_due=p_due,
      current_period_end=coalesce(current_period_end,p_due) where id=s.id;
  end if;
  return 'ok';
end $$;
revoke all on function public.core_asaas_event(text,text,text,text,text,text,date,numeric) from public,anon,authenticated;
grant execute on function public.core_asaas_event(text,text,text,text,text,text,date,numeric) to service_role;
