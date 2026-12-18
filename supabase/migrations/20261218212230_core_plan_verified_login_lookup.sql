alter function public.core_apply_plan_change(uuid,uuid,jsonb) security definer;
alter function public.core_apply_plan_change(uuid,uuid,jsonb) set search_path=pg_catalog,pg_temp;
revoke execute on function public.core_apply_plan_change(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.core_apply_plan_change(uuid,uuid,jsonb) to service_role;