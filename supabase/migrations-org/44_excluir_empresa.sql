-- 44 — Excluir a conta de um assinante (Central › Assinaturas › Excluir). (15/12/2026)
--
-- Cria a função delete_organization(_org): apaga, numa transação só, tudo o que é da empresa
-- (todas as tabelas com organization_id, em várias passadas para respeitar as ligações entre
-- elas) e por fim a própria empresa. Se alguma coisa não puder ser apagada, NADA é apagado.
-- Só o servidor (service_role) pode chamar. A empresa da Hublynx é recusada.
-- Este arquivo só cria a função: não apaga nada ao rodar. Pode rodar mais de uma vez.

create or replace function public.delete_organization(_org uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t text;
  pending text[];
  still text[];
  pass int := 0;
  n bigint;
begin
  if _org is null then raise exception 'Empresa não informada'; end if;
  if _org = '2d4ce02e-5e15-4b0d-8192-0ca9a63aff1f' then raise exception 'A empresa da Hublynx não pode ser excluída'; end if;
  if not exists (select 1 from public.organizations where id = _org) then raise exception 'Empresa não encontrada'; end if;

  select array_agg(c.table_name::text) into pending
  from information_schema.columns c
  join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
  where c.table_schema = 'public' and c.column_name = 'organization_id' and c.table_name <> 'organizations';

  while coalesce(array_length(pending, 1), 0) > 0 and pass < 12 loop
    pass := pass + 1;
    still := array[]::text[];
    foreach t in array pending loop
      begin
        execute format('delete from public.%I where organization_id = $1', t) using _org;
      exception when foreign_key_violation then
        still := still || t;
      end;
    end loop;
    pending := still;
  end loop;
  if coalesce(array_length(pending, 1), 0) > 0 then
    raise exception 'Não foi possível apagar: %', array_to_string(pending, ', ');
  end if;

  delete from public.organizations where id = _org;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Empresa não apagada'; end if;
end $$;

revoke all on function public.delete_organization(uuid) from public, anon, authenticated;
grant execute on function public.delete_organization(uuid) to service_role;

select 'delete_organization criada' as ok;
