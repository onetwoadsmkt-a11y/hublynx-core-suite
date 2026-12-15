begin;
do $$
declare org uuid:=gen_random_uuid(); result text;
begin
insert into public.organizations(id,name,status) values(org,'Teste transacional','trial');
insert into public.subscriptions(user_id,organization_id,status,asaas_customer_id,asaas_subscription_id,billing_cycle,billing_status)
values(gen_random_uuid(),org,'trial',null,null,null,null);
insert into public.billing_checkouts(organization_id,environment,cycle,customer_id,subscription_id,state)
values(org,'production','mensal','cus_fixture','sub_fixture','creating');
perform public.core_link_asaas(org,'production','sub_fixture');
if public.core_asaas_event('production','t0','PAYMENT_RECEIVED','sub_fixture','wrong','p','2026-01-31',169.90)<>'mismatch' then raise exception 'customer';end if;
if public.core_asaas_event('production','t0','PAYMENT_RECEIVED','sub_fixture','cus_fixture','p','2026-01-31',1)<>'mismatch' then raise exception 'price';end if;
if public.core_asaas_event('production','t1','PAYMENT_CONFIRMED','sub_fixture','cus_fixture','p','2026-01-31',169.90)<>'ok' then raise exception 'payment';end if;
if not exists(select from subscriptions where organization_id=org and billing_status='ativo' and current_period_end='2026-02-28') or not exists(select from organizations where id=org and status='active') then raise exception 'activation';end if;
if public.core_asaas_event('production','t1','PAYMENT_CONFIRMED','sub_fixture','cus_fixture','p','2026-01-31',169.90)<>'duplicate' then raise exception 'duplicate';end if;
if public.core_asaas_event('production','t2','PAYMENT_OVERDUE','sub_fixture','cus_fixture','p','2026-01-31',169.90)<>'stale' then raise exception 'late';end if;
perform public.core_asaas_event('production','t3','PAYMENT_OVERDUE','sub_fixture','cus_fixture','p2','2026-02-28',169.90);
if not exists(select from subscriptions where organization_id=org and billing_status='atrasado') then raise exception 'overdue'; end if;
perform public.core_asaas_event('production','t4','SUBSCRIPTION_DELETED','sub_fixture','cus_fixture',null,null,null);
if not exists(select from subscriptions where organization_id=org and billing_status='cancelado') then raise exception 'cancel'; end if;
update billing_checkouts set environment='sandbox' where organization_id=org;
if public.core_asaas_event('sandbox','t5','PAYMENT_RECEIVED','sub_fixture','cus_fixture','p2','2026-02-28',169.90)<>'sandbox' then raise exception 'sandbox'; end if;
end $$;
select count(*) as test_events from public.billing_events where asaas_subscription_id='sub_fixture';
rollback;
