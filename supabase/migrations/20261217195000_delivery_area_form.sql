begin;

do $$
declare
 definition text := pg_get_functiondef('private.operations_save(uuid,text,jsonb)'::regprocedure);
 anchor text := $q$if jsonb_typeof(p->'branch_ids') is distinct from 'array' or jsonb_array_length(p->'branch_ids') not between 1 and 100 then raise exception 'BRANCH_REQUIRED'; end if;$q$;
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected delivery area save definition'; end if;
 definition := replace(definition,anchor,$q$
  if jsonb_typeof(p->'branch_ids') is distinct from 'array' or jsonb_array_length(p->'branch_ids')>100 then raise exception 'BRANCH_REQUIRED'; end if;
  if exists (
   select 1 from jsonb_array_elements_text(p->'branch_ids') chosen(id)
   where not exists (
    select 1 from public.organization_branches ob join public.branches b on b.id=ob.branch_id
    where ob.organization_id=p_org and ob.branch_id=chosen.id::uuid and ob.active and b.active
   ) and not exists (
    select 1 from public.delivery_zone_branches zb
    where zb.organization_id=p_org and zb.zone_id=target and zb.branch_id=chosen.id::uuid
   )
  ) then raise exception 'INVALID_BRANCH_ASSIGNMENT'; end if;
  if active and not exists (
   select 1 from public.organization_branches ob join public.branches b on b.id=ob.branch_id
   where ob.organization_id=p_org and ob.active and b.active
   and ob.branch_id in (select value::uuid from jsonb_array_elements_text(p->'branch_ids'))
  ) then raise exception 'BRANCH_REQUIRED'; end if;
 $q$);
 definition := replace(definition,$q$minimum_minor=coalesce((p->>'minimum_minor')::bigint,0),estimated_minutes=nullif(p->>'estimated_minutes','')::integer$q$,
 $q$minimum_minor=case when p ? 'minimum_minor' then coalesce((p->>'minimum_minor')::bigint,0) else zone.minimum_minor end,estimated_minutes=case when p ? 'estimated_minutes' then nullif(p->>'estimated_minutes','')::integer else zone.estimated_minutes end$q$);
 execute definition;
end $$;

-- Bareeq's legacy storefront does not enforce historical area minimums.
-- Keep configured minimums available to other tenants and retain the values.
do $$
declare
 definition text := pg_get_functiondef('private.delivery_zone_quote(uuid,uuid,bigint)'::regprocedure);
 anchor text := 'if p_subtotal<z.minimum_minor then';
 scoped text := 'exists(select 1 from private.legacy_organization l where l.organization_id=z.organization_id)';
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected delivery quote definition'; end if;
 definition := replace(definition,anchor,'if p_subtotal<z.minimum_minor and not '||scoped||' then');
 execute replace(definition,$q$'minimum_minor',z.minimum_minor$q$,$q$'minimum_minor',case when $q$||scoped||$q$ then 0 else z.minimum_minor end$q$);
end $$;
do $$
declare
 definition text := pg_get_functiondef('public.bareeq_checkout_methods(uuid,text)'::regprocedure);
 anchor text := $q$'minimum_minor',z.minimum_minor$q$;
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected checkout methods definition'; end if;
 execute replace(definition,anchor,$q$'minimum_minor',case when exists(select 1 from private.legacy_organization l where l.organization_id=z.organization_id) then 0 else z.minimum_minor end$q$);
end $$;
commit;