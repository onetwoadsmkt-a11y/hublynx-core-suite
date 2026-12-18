create table public.core_plan_changes (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 actor uuid not null, action text not null, member_id uuid, project_id uuid,
 previous_total numeric not null, new_total numeric not null, quota integer,
 created_at timestamptz not null default now()
);
alter table public.core_plan_changes enable row level security;
revoke all on public.core_plan_changes from anon, authenticated, public;
grant insert, select on public.core_plan_changes to service_role;

create function public.core_apply_plan_change(p_org uuid,p_actor uuid,p_change jsonb)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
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
end $$;
revoke execute on function public.core_apply_plan_change(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.core_apply_plan_change(uuid,uuid,jsonb) to service_role;