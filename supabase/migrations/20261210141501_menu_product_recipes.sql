begin;

create function private.menu_recipe_status(org uuid, product text) returns text
language sql stable set search_path='' as $$
  with choices as (
    select v.id from public.variants v where v.product_id=product and v.available
    union all select null::uuid where not exists(select 1 from public.variants v where v.product_id=product and v.available)
  ), base as (
    select c.id variant, f.channel, r.id, r.tracked, r.ingredients
    from choices c cross join (values('counter'),('collection'),('delivery')) f(channel)
    left join lateral private.order_recipe(org,product,c.id,null,f.channel) r on true
  ), required as (
    select id,tracked,ingredients,false modifier,null::jsonb base_ingredients from base
    union all
    select r.id,r.tracked,r.ingredients,true,b.ingredients from base b join public.product_modifiers pm on pm.product_id=product
    join public.modifiers m on m.id=pm.modifier_id and m.available
    left join lateral private.order_recipe(org,product,b.variant,m.id,b.channel) r on true where b.tracked
  )
  select case when bool_or(id is null or (tracked and (
    jsonb_array_length(ingredients)=0 or exists(select 1 from jsonb_array_elements(ingredients) j
      where not exists(select 1 from public.inventory_items i where i.organization_id=org and i.id=(j->>'item_id')::uuid and i.active)
        or (modifier and j->>'replaces_item_id' is not null and not exists(select 1 from jsonb_array_elements(base_ingredients) b where b->>'item_id'=j->>'replaces_item_id')))))) then 'incomplete'
    when bool_and(not tracked) filter (where not modifier) then 'not_tracked' else 'complete' end from required
$$;
revoke all on function private.menu_recipe_status(uuid,text) from public,anon,authenticated;

create function private.menu_recipes_read(p_org uuid,p_branch uuid,p_product text default null,p_variant uuid default null,p_modifier uuid default null,p_fulfillment text default 'all') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or p_branch is null or not private.organization_can(p_org,'recipes.manage',p_branch) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_product is null then
    return coalesce((select jsonb_object_agg(p.product_id,private.menu_recipe_status(p_org,p.product_id)) from public.organization_products p where p.organization_id=p_org),'{}');
  end if;
  return coalesce((select jsonb_build_object('version',r.version,'tracked',r.tracked,'ingredients',
    (select coalesce(jsonb_agg(j.value||jsonb_build_object('name_ar',i.name_ar,'replacement_name',replacement.name,'unit_cost_minor',case when b.quantity>0 then (b.value_minor/b.quantity)::text end,'active',coalesce(i.active,false)) order by j.ordinality),'[]')
     from jsonb_array_elements(r.ingredients) with ordinality j(value,ordinality)
     left join public.inventory_items i on i.organization_id=p_org and i.id=(j.value->>'item_id')::uuid
     left join public.inventory_items replacement on replacement.organization_id=p_org and replacement.id=(j.value->>'replaces_item_id')::uuid
     left join public.stock_balances b on b.organization_id=p_org and b.branch_id=p_branch and b.item_id=i.id))
   from public.recipe_versions r where r.organization_id=p_org and r.product_id=p_product and r.variant_id is not distinct from p_variant and r.modifier_id is not distinct from p_modifier and r.fulfillment=p_fulfillment
   order by r.version desc limit 1),jsonb_build_object('version',0,'tracked',true,'ingredients','[]'::jsonb));
end $$;
revoke all on function private.menu_recipes_read(uuid,uuid,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.menu_recipes_read(uuid,uuid,text,uuid,uuid,text) to authenticated;
create function public.menu_recipes_read(p_org uuid,p_branch uuid,p_product text default null,p_variant uuid default null,p_modifier uuid default null,p_fulfillment text default 'all') returns jsonb language sql stable security invoker set search_path='' as $$select private.menu_recipes_read(p_org,p_branch,p_product,p_variant,p_modifier,p_fulfillment)$$;
revoke all on function public.menu_recipes_read(uuid,uuid,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.menu_recipes_read(uuid,uuid,text,uuid,uuid,text) to authenticated;

create function private.menu_product_save(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  session_id uuid := (auth.jwt()->>'session_id')::uuid;
  branch uuid := (p->>'branch_id')::uuid;
  product jsonb := p->'product';
  product_key text := product->>'id';
  recipe jsonb;
  recipes jsonb := coalesce(p->'recipes','[]');
  prior private.inventory_requests;
  result jsonb;
begin
  if actor is null or branch is null or public.bareeq_staff(actor,session_id) is distinct from 'founder'
    or not private.organization_can(p_org,'recipes.manage',branch)
    or not private.inventory_enabled(p_org,'recipes')
    or not exists(select 1 from private.legacy_organization l where l.organization_id=p_org) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_key is null or p_action is distinct from 'menu.product.save' or coalesce(product_key,'')='' then raise exception 'INVALID_REQUEST'; end if;
  perform private.inventory_keys(p,array['branch_id','product','recipes']);
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
  select * into prior from private.inventory_requests where organization_id=p_org and key=p_key;
  if found then
    if prior.action<>p_action or prior.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return prior.response;
  end if;
  perform pg_advisory_xact_lock(710051);
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||'recipe:'||product_key,0));
  if exists(select 1 from public.products t where t.id=product_key)
    and not exists(select 1 from public.organization_products t where t.organization_id=p_org and t.product_id=product_key) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  result := public.bareeq_menu_save('products',product,actor,session_id);
  if jsonb_typeof(recipes)<>'array' or jsonb_array_length(recipes)>100 then raise exception 'INVALID_REQUEST'; end if;
  for recipe in select value from jsonb_array_elements(recipes) loop
    perform private.inventory_keys(recipe,array['version','ingredients','variant_id','modifier_id','fulfillment']);
    if recipe->'ingredients' = '[]'::jsonb then
      if (result->>'available')::boolean and (result->>'active')::boolean then raise exception 'RECIPE_INCOMPLETE'; end if;
      -- Append a tracked, empty revision only for an existing configuration.
      -- The order engine treats this revision as incomplete.
      insert into public.recipe_versions(organization_id,product_id,variant_id,modifier_id,fulfillment,version,tracked,ingredients,created_by)
        select r.organization_id,r.product_id,r.variant_id,r.modifier_id,r.fulfillment,r.version+1,true,'[]',actor
        from public.recipe_versions r where r.organization_id=p_org and r.product_id=product_key
          and r.variant_id is not distinct from (recipe->>'variant_id')::uuid and r.modifier_id is not distinct from (recipe->>'modifier_id')::uuid
          and r.fulfillment=recipe->>'fulfillment' and r.version=(recipe->>'version')::integer and r.tracked
          and not exists(select 1 from public.recipe_versions newer where newer.organization_id=r.organization_id and newer.product_id=r.product_id
            and newer.variant_id is not distinct from r.variant_id and newer.modifier_id is not distinct from r.modifier_id and newer.fulfillment=r.fulfillment and newer.version>r.version);
      if not found then raise exception 'VERSION_CONFLICT'; end if;
      insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,actor,'recipe.clear',jsonb_build_object('product_id',product_key,'configuration',recipe));
    else
      perform private.management_command(p_org,'recipe.save',gen_random_uuid(),recipe||jsonb_build_object('product_id',product_key,'tracked',true));
    end if;
  end loop;
  if (result->>'available')::boolean and (result->>'active')::boolean and private.menu_recipe_status(p_org,product_key)='incomplete' then
    raise exception 'RECIPE_INCOMPLETE';
  end if;
  insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,p_action,p,result);
  return result;
end $$;
revoke all on function private.menu_product_save(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.menu_product_save(uuid,text,uuid,jsonb) to authenticated;
create function public.menu_product_save(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.menu_product_save(p_org,p_action,p_key,p)$$;
revoke all on function public.menu_product_save(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.menu_product_save(uuid,text,uuid,jsonb) to authenticated;
commit;
