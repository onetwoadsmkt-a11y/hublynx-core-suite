create or replace function public.core_ai_lookup(search_name text)
returns table(id uuid,name text,city text,state text,stage text)
language plpgsql stable security invoker set search_path='' as $$
declare
  term text := lower(trim(left(search_name,254)));
  digits text := regexp_replace(term,'[^0-9]','','g');
  mail boolean := strpos(term,'@')>0;
begin
  if length(term)<2 then return; end if;
  if not mail and term !~ '^[+()0-9. /-]+$' then
    return query select * from public.core_ai_search_leads(term);
    return;
  end if;
  if not mail and length(digits) not between 8 and 15 then return; end if;
  return query
  select l.id,l.name::text,l.city::text,l.state::text,s.name::text
  from public.leads l join public.pipeline_stages s on s.id=l.stage_id and s.organization_id=l.organization_id
  where l.organization_id='bb176c8f-59db-4d67-89ba-9ef29767ae29'
    and s.pipeline_id in ('6c8c2e79-48fc-408e-8a1d-80975663da75','43a68719-131b-46aa-8e9a-2cd6d0633379')
    and case when mail then lower(trim(l.email))=term
      else right(regexp_replace(l.phone,'[^0-9]','','g'),length(digits))=digits
        or (left(digits,2)='55' and length(digits) in (12,13)
            and regexp_replace(l.phone,'[^0-9]','','g')=substr(digits,3))
    end
  order by l.name,l.id limit 10;
end $$;
revoke all on function public.core_ai_lookup(text) from public,anon;
grant execute on function public.core_ai_lookup(text) to authenticated;
