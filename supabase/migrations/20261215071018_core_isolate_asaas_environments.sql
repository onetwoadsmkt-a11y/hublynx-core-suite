-- Isola a reserva de checkout de cada ambiente e vincula a assinatura atomicamente.
alter table public.billing_checkouts drop constraint billing_checkouts_pkey,
  add primary key (organization_id,environment);
create function public.core_link_asaas(p_org uuid,p_env text,p_subscription text)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.billing_checkouts%rowtype;
begin
  select * into strict c from public.billing_checkouts where organization_id=p_org
    and environment=p_env and state='creating' and customer_id is not null
    and subscription_id=p_subscription for update;
  if p_env='production' then
    perform 1 from public.organizations where id=p_org and status='trial' for update;
    if not found then raise exception 'Organization changed'; end if;
    update public.subscriptions set asaas_customer_id=c.customer_id,asaas_subscription_id=p_subscription,
      billing_cycle=c.cycle,billing_status='pendente'
      where organization_id=p_org and status='trial' and asaas_subscription_id is null;
    if not found then raise exception 'Subscription changed'; end if;
  end if;
  update public.billing_checkouts set state='linked' where organization_id=p_org and environment=p_env;
end $$;
revoke all on function public.core_link_asaas(uuid,text,text) from public,anon,authenticated;
grant execute on function public.core_link_asaas(uuid,text,text) to service_role;
