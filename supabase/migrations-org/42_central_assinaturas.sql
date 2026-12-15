-- 42 — Central de Assinaturas: conta da Hublynx só administra, Valesafe separada,
--      novos módulos (CRM, Projetos, Atendimento, Core AI, Formulários) e plano Core AI
--      com franquia mensal e consumo. (15/12/2026)
--
-- O que faz, tudo numa transação (ou faz tudo, ou nada). Pode rodar mais de uma vez.
--  1. Modo suporte sempre isolado: quando a administradora da plataforma abre uma empresa,
--     o banco mostra SÓ aquela empresa, mesmo que ela ainda seja membro (antes, nas empresas
--     em que era membro, os dados apareciam juntos).
--  2. Valesafe Expansão separada da hublynx.dev@gmail.com (mesma regra da 39b): os registros
--     da Valesafe que estão no nome da hublynx.dev passam para a administradora da Valesafe e a
--     hublynx.dev sai da equipe da Valesafe. Cópia de tudo em backup_42. Se a Valesafe ainda não
--     tiver outra administradora, esta parte é pulada (aviso) e o resto continua.
--  3. Módulos: Formulários, Atendimento e Core AI viram módulos próprios. Quem já tem o CRM
--     ganha Formulários e Atendimento ligados (nada some para ninguém). Agenda/Tarefas passa a
--     ser base (sempre liberada). Core AI fica ligado só para a Valesafe (como hoje).
--  4. Plano Core AI: franquia mensal por empresa (org_ai_plans) e registro de uso (ai_usage).
--
-- NÃO apaga dados de negócio. Bloco para desfazer a parte 2 no fim do arquivo.

begin;

create schema if not exists backup_42;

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

-- ---------------------------------------------------------------- 2) Valesafe separada
do $$
declare
  v_admin_email text := null;   -- opcional: e-mail da responsável da Valesafe (vazio = a administradora mais antiga)
  v_val uuid := 'bb176c8f-59db-4d67-89ba-9ef29767ae29';
  v_hub uuid;
  v_admin uuid;
  t text; col text; n bigint;
begin
  select id into v_hub from auth.users where lower(email) = 'hublynx.dev@gmail.com';
  if v_hub is null then raise notice 'Conta hublynx.dev não encontrada: parte 2 pulada'; return; end if;
  if not exists (select 1 from public.organizations where id = v_val) then
    raise notice 'Valesafe não encontrada: parte 2 pulada'; return;
  end if;

  if v_admin_email is not null then
    select id into v_admin from auth.users where lower(email) = lower(v_admin_email);
  else
    select m.user_id into v_admin from public.organization_members m
    where m.organization_id = v_val and m.user_id <> v_hub and m.role = 'org_admin' and m.status = 'active'
    order by m.created_at limit 1;
  end if;
  if v_admin is null or v_admin = v_hub then
    raise notice 'A Valesafe ainda não tem administradora além da hublynx.dev: parte 2 pulada. Promova alguém a administrador da Valesafe e rode de novo.';
    return;
  end if;

  -- tabelas com empresa e dono
  for t in
    select c1.table_name from information_schema.columns c1
    join information_schema.columns c2 on c2.table_schema = c1.table_schema and c2.table_name = c1.table_name
    join information_schema.tables tb on tb.table_schema = c1.table_schema and tb.table_name = c1.table_name and tb.table_type = 'BASE TABLE'
    where c1.table_schema = 'public' and c1.column_name = 'owner_id' and c2.column_name = 'organization_id'
  loop
    execute format('create table if not exists backup_42.%I as select id, owner_id from public.%I where false', t, t);
    execute format('insert into backup_42.%I select id, owner_id from public.%I where organization_id = %L and owner_id = %L', t, t, v_val, v_hub);
    execute format('update public.%I set owner_id = %L where organization_id = %L and owner_id = %L', t, v_admin, v_val, v_hub);
    get diagnostics n = row_count;
    if n > 0 then raise notice '% → % registros passados para a Valesafe', t, n; end if;
  end loop;

  -- tabelas filhas (só dono), ligadas a um pai da Valesafe
  for t, col in
    select c1.table_name, c3.column_name from information_schema.columns c1
    join information_schema.tables tb on tb.table_schema = c1.table_schema and tb.table_name = c1.table_name and tb.table_type = 'BASE TABLE'
    join information_schema.columns c3 on c3.table_schema = c1.table_schema and c3.table_name = c1.table_name
         and c3.column_name in ('task_id', 'project_id', 'form_id', 'lead_id')
    where c1.table_schema = 'public' and c1.column_name = 'owner_id'
      and not exists (select 1 from information_schema.columns c2 where c2.table_schema = 'public'
                      and c2.table_name = c1.table_name and c2.column_name = 'organization_id')
      and exists (select 1 from information_schema.columns ci where ci.table_schema = 'public'
                  and ci.table_name = c1.table_name and ci.column_name = 'id')
  loop
    execute format('create table if not exists backup_42.%I as select id, owner_id from public.%I where false', t || '__' || col, t);
    execute format(
      'insert into backup_42.%I select x.id, x.owner_id from public.%I x where x.owner_id = %L and x.%I in (select id from public.%I where organization_id = %L)',
      t || '__' || col, t, v_hub, col,
      case col when 'task_id' then 'tasks' when 'project_id' then 'projects' when 'form_id' then 'forms' else 'leads' end, v_val);
    execute format(
      'update public.%I x set owner_id = %L where x.owner_id = %L and x.%I in (select id from public.%I where organization_id = %L)',
      t, v_admin, v_hub, col,
      case col when 'task_id' then 'tasks' when 'project_id' then 'projects' when 'form_id' then 'forms' else 'leads' end, v_val);
    get diagnostics n = row_count;
    if n > 0 then raise notice '% (por %) → % registros', t, col, n; end if;
  end loop;

  -- hublynx.dev sai da equipe da Valesafe (continua atendendo pelo modo suporte)
  create table if not exists backup_42.organization_members as
    select * from public.organization_members where organization_id = v_val and user_id = v_hub;
  create table if not exists backup_42.user_module_permissions as
    select * from public.user_module_permissions where organization_id = v_val and user_id = v_hub;
  delete from public.user_module_permissions where organization_id = v_val and user_id = v_hub;
  delete from public.organization_members where organization_id = v_val and user_id = v_hub;
  update public.organizations set legacy_owner_id = v_admin, updated_at = now()
   where id = v_val and legacy_owner_id = v_hub;
  raise notice 'Valesafe separada: hublynx.dev fora da equipe';
end $$;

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

-- ============================================================================
-- DESFAZER a parte 2 (só se precisar). Rodar inteiro, de uma vez:
-- ============================================================================
-- begin;
-- do $$ declare t text; begin
--   for t in select table_name from information_schema.tables where table_schema = 'backup_42'
--     and table_name not in ('organization_members','user_module_permissions') loop
--     execute format('update public.%I x set owner_id = b.owner_id from backup_42.%I b where x.id = b.id',
--                    split_part(t, '__', 1), t);
--   end loop;
-- end $$;
-- insert into public.organization_members select * from backup_42.organization_members on conflict do nothing;
-- insert into public.user_module_permissions select * from backup_42.user_module_permissions on conflict do nothing;
-- commit;
