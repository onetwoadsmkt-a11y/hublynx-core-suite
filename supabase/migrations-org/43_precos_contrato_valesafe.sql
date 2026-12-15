-- 43 — Tabela de preços aprovada (15/12/2026): condições por contrato, Core AI em todo plano
--      (50 análises incluídas) e o contrato da Valesafe Expansão.
--
-- Rodar depois da 42. Tudo numa transação. Pode rodar mais de uma vez.
--  1. org_contract_terms: mensalidade fixa, usuários incluídos, teto e renovação automática por empresa.
--  2. org_ai_plans.free_until: Core AI sem custo até uma data.
--  3. Core AI ligado para toda empresa com CRM, com 50 análises/mês incluídas (quem já tem plano mantém).
--  4. Valesafe Expansão: R$ 169,90 mensal, renovação automática, até 10 usuários incluídos,
--     Core AI 300 análises sem custo até 28/02/2027.
-- NÃO altera leads, tarefas, projetos nem pessoas.

begin;

-- 1) condições do contrato
create table if not exists public.org_contract_terms (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  fixed_price numeric(10,2) check (fixed_price is null or fixed_price >= 0),
  included_users integer check (included_users is null or included_users >= 0),
  user_cap integer not null default 10 check (user_cap >= 0),
  auto_renew boolean not null default true,
  notes text,
  updated_at timestamptz not null default now()
);
alter table public.org_contract_terms enable row level security;
drop policy if exists "members read contract terms" on public.org_contract_terms;
create policy "members read contract terms" on public.org_contract_terms for select to authenticated
  using (public.is_org_member(organization_id));
grant select on public.org_contract_terms to authenticated;
grant all on public.org_contract_terms to service_role;

-- 2) Core AI sem custo até uma data
alter table public.org_ai_plans add column if not exists free_until date;

-- 3) Core AI em todo plano com CRM (50 incluídas)
insert into public.organization_modules (organization_id, module_id, enabled, activated_at)
select om.organization_id, ai.id, true, now()
from public.organization_modules om
join public.modules c on c.id = om.module_id and c.code = 'crm'
join public.modules ai on ai.code = 'core_ai'
where om.enabled
on conflict (organization_id, module_id) do update set enabled = true;

insert into public.org_ai_plans (organization_id, monthly_quota, price_monthly, active)
select om.organization_id, 50, 0, true
from public.organization_modules om
join public.modules ai on ai.id = om.module_id and ai.code = 'core_ai'
where om.enabled
on conflict (organization_id) do nothing;

-- quem tem CRM passa a ter Core AI também nas próximas empresas
create or replace function public.tg_crm_brings_forms()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.enabled and exists (select 1 from public.modules where id = new.module_id and code = 'crm') then
    insert into public.organization_modules (organization_id, module_id, enabled, activated_at)
    select new.organization_id, m.id, true, now() from public.modules m where m.code in ('forms', 'atendimento', 'core_ai')
    on conflict (organization_id, module_id) do nothing;
    insert into public.org_ai_plans (organization_id, monthly_quota, price_monthly, active)
    values (new.organization_id, 50, 0, true)
    on conflict (organization_id) do nothing;
  end if;
  return new;
end $$;

-- 4) Valesafe Expansão
do $$
declare
  v_val uuid := 'bb176c8f-59db-4d67-89ba-9ef29767ae29';
  v_owner uuid;
  v_sub uuid;
begin
  if not exists (select 1 from public.organizations where id = v_val) then
    raise notice 'Valesafe não encontrada: parte 4 pulada'; return;
  end if;

  insert into public.org_contract_terms (organization_id, fixed_price, included_users, user_cap, auto_renew, notes, updated_at)
  values (v_val, 169.90, 10, 10, true, 'Cliente piloto: R$ 169,90 mensal, até 10 usuários. Core AI 300 sem custo até 28/02/2027.', now())
  on conflict (organization_id) do update set fixed_price = 169.90, included_users = 10, user_cap = 10,
    auto_renew = true, notes = excluded.notes, updated_at = now();

  insert into public.org_ai_plans (organization_id, monthly_quota, price_monthly, active, free_until, updated_at)
  values (v_val, 300, 59.90, true, '2027-02-28', now())
  on conflict (organization_id) do update set monthly_quota = 300, price_monthly = 59.90, active = true,
    free_until = '2027-02-28', updated_at = now();

  update public.organizations set status = 'active', contracted_users = 10, updated_at = now() where id = v_val;

  select id into v_sub from public.subscriptions where organization_id = v_val order by updated_at desc nulls last limit 1;
  if v_sub is null then
    select m.user_id into v_owner from public.organization_members m
      join auth.users u on u.id = m.user_id
      where m.organization_id = v_val and m.role = 'org_admin' and m.status = 'active'
        and lower(u.email) <> 'hublynx.dev@gmail.com'
      order by m.created_at limit 1;
    if v_owner is null then select legacy_owner_id into v_owner from public.organizations where id = v_val; end if;
    if v_owner is null then select user_id into v_owner from public.organization_members where organization_id = v_val and status = 'active' order by created_at limit 1; end if;
    insert into public.subscriptions (user_id, organization_id, account_name, plan, status, price_monthly, started_at)
    values (v_owner, v_val, 'Valesafe Expansão', 'plano_core', 'ativo', 169.90, now())
    returning id into v_sub;
  else
    update public.subscriptions set plan = 'plano_core', status = 'ativo', price_monthly = 169.90, updated_at = now() where id = v_sub;
  end if;
  -- colunas que existem só em algumas instalações
  begin update public.subscriptions set monthly_price = 169.90 where id = v_sub; exception when undefined_column then null; end;
  begin update public.subscriptions set billing_cycle = 'mensal' where id = v_sub and asaas_subscription_id is null; exception when undefined_column or check_violation then null; end;
  raise notice 'Valesafe: contrato R$ 169,90 mensal, até 10 usuários, Core AI 300 até 28/02/2027';
end $$;

commit;

-- Conferência
select o.name as empresa, t.fixed_price as mensalidade, t.included_users as usuarios_incluidos, t.auto_renew as renovacao_automatica,
       a.monthly_quota as core_ai_analises, a.free_until as core_ai_sem_custo_ate
from public.organizations o
left join public.org_contract_terms t on t.organization_id = o.id
left join public.org_ai_plans a on a.organization_id = o.id
where o.id = 'bb176c8f-59db-4d67-89ba-9ef29767ae29';
