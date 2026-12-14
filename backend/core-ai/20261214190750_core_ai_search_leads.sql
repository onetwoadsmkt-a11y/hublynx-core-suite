create function public.core_ai_search_leads(search_name text)
returns table(id uuid,name text,city text,state text,stage text)
language sql stable security invoker set search_path = ''
as $$
 with term as (
   select translate(lower(btrim(regexp_replace(left(search_name,100),'[[:space:]]+',' ','g'))),'áàâãäéèêëíìîïóòôõöúùûüçñ','aaaaaeeeeiiiiooooouuuucn') as q
 ), candidates as (
   select l.id, l.name::text, l.city::text, l.state::text, s.name::text as stage,
     translate(lower(btrim(l.name)),'áàâãäéèêëíìîïóòôõöúùûüçñ','aaaaaeeeeiiiiooooouuuucn') as normalized
   from public.leads l join public.pipeline_stages s
     on s.id=l.stage_id and s.organization_id=l.organization_id
   where l.organization_id='bb176c8f-59db-4d67-89ba-9ef29767ae29'
     and s.pipeline_id in ('6c8c2e79-48fc-408e-8a1d-80975663da75','43a68719-131b-46aa-8e9a-2cd6d0633379')
 )
 select c.id,c.name,c.city,c.state,c.stage
 from candidates c cross join term
 where length(q)>=2 and not exists (
   select 1 from unnest(string_to_array(q,' ')) as tokens(word) where strpos(normalized,word)=0
 )
 order by (normalized=q) desc, (strpos(normalized,q)=1) desc,
   (strpos(' '||normalized,' '||q)>0) desc, (strpos(normalized,q)>0) desc,
   normalized,c.id
 limit 10
$$;
revoke execute on function public.core_ai_search_leads(text) from public,anon;
grant execute on function public.core_ai_search_leads(text) to authenticated;