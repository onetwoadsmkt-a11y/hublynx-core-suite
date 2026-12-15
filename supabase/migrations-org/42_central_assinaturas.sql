-- 42 — Central de Assinaturas: conta da Hublynx só administra (modo suporte isolado),
--      novos módulos (CRM, Projetos, Atendimento, Core AI, Formulários) e plano Core AI
--      com franquia mensal e consumo. (15/12/2026)
--
-- O que faz, tudo numa transação (ou faz tudo, ou nada). Pode rodar mais de uma vez.
--  1. Modo suporte sempre isolado: quando a administradora da plataforma abre uma empresa,
--     o banco mostra SÓ aquela empresa, mesmo que ela ainda seja membro (antes, nas empresas
--     em que era membro, os dados apareciam juntos).
--  2. Valesafe: NADA muda nos dados (leads, tarefas, agendamentos, donos e equipe ficam iguais).
--  3. Módulos: Formulários, Atendimento e Core AI viram módulos próprios. Quem já tem o CRM
--     ganha Formulários e Atendimento ligados (nada some para ninguém). Agenda/Tarefas passa a
--     ser base (sempre liberada). Core AI fica ligado só para a Valesafe (como hoje).
--  4. Plano Core AI: franquia mensal por empresa (org_ai_plans) e registro de uso (ai_usage).
--
-- NÃO apaga nem altera dados de negócio.

begin;

-- ---------------------------------------------------------------- 1) modo suporte isolado
create or replace function public.set_support_org(_org uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then return null; end if;
  if _org is null then
    delete from public.platform_admin_context where user_id = auth.uid();
    return null;
  end if;
  if not exists (select 1 from public.organizations where id = _org) then return null; end if;
  insert into public.platform_admin_context (user_id, organization_id, updated_at)
  values (auth.uid(), _org, now())
  on conflict (user_id) do update set organization_id = excluded.organization_id, updated_at = now();
  return _org;
end $$;
revoke all on function public.set_support_org(uuid) from public, anon;
grant execute on function public.set_support_org(uuid) to authenticated;

-- ---------------------------------------------------------------- 2) Valesafe
-- Sem troca de dono e sem tirar ninguém da equipe: nenhum lead, tarefa ou agendamento da
-- Valesafe é alterado. A hublynx.dev deixa de ver dados misturados pela parte 1 + o código
-- (a conta da plataforma só entra em empresas pelo modo suporte).

-- ---------------------------------------------------------------- 3) módulos
insert into public.modules (code, name, description, active, public, sort_order) values
  ('forms',       'Formulários', 'Formulários de captação com link e incorporação no site.', true, true, 2),
  ('atendimento', 'Atendimento', 'Caixa de atendimento e conversas com os leads.',            true, true, 3),
  ('core_ai',     'Core AI',     'Análise de leads com inteligência artificial (franquia mensal).', true, true, 5)
on conflict (code) do nothing;
update public.modules set name = 'CRM', description = 'Dashboard, pipeline, leads, clientes e relatórios.', sort_order = 1 where code = 'crm';
update public.modules set name = 'Projetos', sort_order = 4 where code = 'projects';
update public.modules set name = 'Agenda e tarefas', description = 'Base do Core: sempre liberada.', public = false, sort_order = 9 where code = 'tasks';

-- quem tem o CRM ganha Formulários e Atendimento (empresa e pessoas)
insert into public.organization_modules (organization_id, module_id, enabled, activated_at)
select om.organization_id, nm.id, true, now()
from public.organization_modules om
join public.modules c on c.id = om.module_id and c.code = 'crm'
join public.modules nm on nm.code in ('forms', 'atendimento')
where om.enabled
on conflict (organization_id, module_id) do nothing;

insert into public.user_module_permissions (organization_id, user_id, module_id, can_access)
select p.organization_id, p.user_id, nm.id, true
from public.user_module_permissions p
join public.modules c on c.id = p.module_id and c.code = 'crm'
join public.modules nm on nm.code in ('forms', 'atendimento')
where p.can_access
on conflict do nothing;

-- daqui em diante: ligar o CRM numa empresa (teste grátis, cadastro pela Central) liga
-- também Formulários e Atendimento, como era antes da divisão
create or replace function public.tg_crm_brings_forms()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.enabled and exists (select 1 from public.modules where id = new.module_id and code = 'crm') then
    insert into public.organization_modules (organization_id, module_id, enabled, activated_at)
    select new.organization_id, m.id, true, now() from public.modules m where m.code in ('forms', 'atendimento')
    on conflict (organization_id, module_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_crm_brings_forms on public.organization_modules;
create trigger trg_crm_brings_forms after insert on public.organization_modules
  for each row execute function public.tg_crm_brings_forms();

-- Core AI: ligado para a Valesafe (piloto)
insert into public.organization_modules (organization_id, module_id, enabled, activated_at)
select 'bb176c8f-59db-4d67-89ba-9ef29767ae29', id, true, now() from public.modules where code = 'core_ai'
  and exists (select 1 from public.organizations where id = 'bb176c8f-59db-4d67-89ba-9ef29767ae29')
on conflict (organization_id, module_id) do update set enabled = true;

-- ---------------------------------------------------------------- 4) plano Core AI e consumo
create table if not exists public.org_ai_plans (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  monthly_quota integer not null default 300 check (monthly_quota >= 0),
  price_monthly numeric(10,2) not null default 0 check (price_monthly >= 0),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.org_ai_plans enable row level security;
drop policy if exists "members read ai plan" on public.org_ai_plans;
create policy "members read ai plan" on public.org_ai_plans for select to authenticated
  using (public.is_org_member(organization_id));
grant select on public.org_ai_plans to authenticated;
grant all on public.org_ai_plans to service_role;

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  feature text not null default 'analise_lead',
  units integer not null default 1 check (units > 0),
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_org_month on public.ai_usage (organization_id, created_at desc);
alter table public.ai_usage enable row level security;
drop policy if exists "members read ai usage" on public.ai_usage;
create policy "members read ai usage" on public.ai_usage for select to authenticated
  using (public.is_org_member(organization_id));
grant select on public.ai_usage to authenticated;
grant all on public.ai_usage to service_role;

insert into public.org_ai_plans (organization_id, monthly_quota, price_monthly, active)
select 'bb176c8f-59db-4d67-89ba-9ef29767ae29', 300, 0, true
where exists (select 1 from public.organizations where id = 'bb176c8f-59db-4d67-89ba-9ef29767ae29')
on conflict (organization_id) do nothing;

commit;

-- Conferência
select code, name, public, sort_order from public.modules order by sort_order;
select o.name as empresa, u.email, m.role, m.status
from public.organization_members m
join public.organizations o on o.id = m.organization_id
join auth.users u on u.id = m.user_id
where lower(u.email) = 'hublynx.dev@gmail.com';
