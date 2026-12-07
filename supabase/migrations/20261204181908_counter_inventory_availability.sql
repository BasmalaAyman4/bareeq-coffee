begin;
-- One recipe resolver for previews and immutable order plans.
create function private.order_line_inventory(p_org uuid,p_product text,p_variant uuid,p_modifiers jsonb,p_quantity integer,p_fulfillment text)
returns jsonb language plpgsql stable set search_path='' as $$
declare recipe public.recipe_versions; extra public.recipe_versions; modifier uuid; ingredient jsonb; key text; replacement text; quantity numeric;
 per_unit jsonb='{}'; base_per_unit jsonb; additions jsonb='{}'; replaced text[]=array[]::text[]; recipe_ids jsonb; ingredients jsonb='[]'; item public.inventory_items;
begin
 if not exists(select 1 from public.organization_products where organization_id=p_org and product_id=p_product) then raise exception 'RECIPE_MISSING'; end if;
 recipe=private.order_recipe(p_org,p_product,p_variant,null,p_fulfillment);
 if recipe.id is null then raise exception 'RECIPE_MISSING'; end if;
 recipe_ids=jsonb_build_array(recipe.id);
 if recipe.tracked then
  if jsonb_array_length(recipe.ingredients)=0 then raise exception 'RECIPE_INCOMPLETE'; end if;
  for ingredient in select value from jsonb_array_elements(recipe.ingredients) loop
   per_unit=jsonb_set(per_unit,array[ingredient->>'item_id'],ingredient->'quantity');
  end loop;
 end if;
 base_per_unit=per_unit;
 for modifier in select value::uuid from jsonb_array_elements_text(p_modifiers) order by value loop
  extra=private.order_recipe(p_org,p_product,p_variant,modifier,p_fulfillment);
  if extra.id is null then
   if recipe.tracked then raise exception 'MODIFIER_RECIPE_MISSING'; end if;
   continue;
  end if;
  recipe_ids=recipe_ids||jsonb_build_array(extra.id);
  for ingredient in select value from jsonb_array_elements(extra.ingredients) loop
   key=ingredient->>'item_id'; replacement=ingredient->>'replaces_item_id';
   if replacement is not null then
    if not (base_per_unit ? replacement) or replacement=any(replaced) then raise exception 'INVALID_REPLACEMENT'; end if;
    replaced=array_append(replaced,replacement); per_unit=per_unit-replacement;
   end if;
   quantity=coalesce((additions->>key)::numeric,0)+(ingredient->>'quantity')::numeric;
   additions=jsonb_set(additions,array[key],to_jsonb(quantity));
  end loop;
 end loop;
 for key,quantity in select e.key,(e.value#>>'{}')::numeric from jsonb_each(additions) e loop
  per_unit=jsonb_set(per_unit,array[key],to_jsonb(coalesce((per_unit->>key)::numeric,0)+quantity));
 end loop;
 for key,quantity in select e.key,(e.value#>>'{}')::numeric from jsonb_each(per_unit) e order by e.key loop
  select * into item from public.inventory_items where organization_id=p_org and id=key::uuid and active;
  if not found then raise exception 'INVALID_INGREDIENT'; end if;
  quantity=quantity*p_quantity;
  if quantity<=0 or quantity<>round(quantity,6) or (item.base_unit='piece' and quantity<>trunc(quantity)) then raise exception 'INVALID_QUANTITY'; end if;
  ingredients=ingredients||jsonb_build_array(jsonb_build_object('item_id',item.id,'name',item.name,'base_unit',item.base_unit,'quantity',quantity));
 end loop;
 return jsonb_build_object('recipe_ids',recipe_ids,'ingredients',ingredients);
end $$;
revoke all on function private.order_line_inventory(uuid,text,uuid,jsonb,integer,text) from public,anon,authenticated,service_role;

create or replace function private.order_inventory_plan(p_order uuid,p_org uuid,p_branch uuid,p_fulfillment text) returns void
language plpgsql set search_path='' as $$
declare oi public.order_items; key text; lines jsonb='[]'; resolved jsonb; mods jsonb;
begin
 if exists(select 1 from private.order_inventory_plans where order_id=p_order) then return; end if;
 for key in select distinct product_id from public.order_items where order_id=p_order order by product_id loop
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||'recipe:'||key,0));
 end loop;
 for oi in select * from public.order_items where order_id=p_order order by id loop
  select coalesce(jsonb_agg(modifier_id order by modifier_id),'[]') into mods from public.order_item_modifiers where item_id=oi.id;
  resolved=private.order_line_inventory(p_org,oi.product_id,oi.variant_id,mods,oi.quantity,p_fulfillment);
  lines=lines||jsonb_build_array(resolved||jsonb_build_object('order_item_id',oi.id,'product_id',oi.product_id,'ordered_quantity',oi.quantity));
 end loop;
 if jsonb_array_length(lines)=0 then raise exception 'INVALID_ITEMS'; end if;
 insert into private.order_inventory_plans(order_id,organization_id,branch_id,lines) values(p_order,p_org,p_branch,lines);
end $$;

create function private.order_inventory_shortages(p_org uuid,p_branch uuid,p_lines jsonb) returns jsonb
language sql stable set search_path='' as $$
 with requirements as (
  select (i->>'item_id')::uuid item_id,sum((i->>'quantity')::numeric) required
  from jsonb_array_elements(p_lines) l cross join lateral jsonb_array_elements(l->'ingredients') i group by 1
 )
 select coalesce(jsonb_agg(jsonb_build_object('item_id',r.item_id,'name',i.name,'name_ar',i.name_ar,'unit',i.base_unit,
  'required',r.required::text,'available',coalesce(b.quantity-b.reserved_quantity,0)::text) order by r.item_id),'[]')
 from requirements r join public.inventory_items i on i.id=r.item_id and i.organization_id=p_org
 left join public.stock_balances b on b.organization_id=p_org and b.branch_id=p_branch and b.item_id=r.item_id
 where r.required>coalesce(b.quantity-b.reserved_quantity,0)
$$;
revoke all on function private.order_inventory_shortages(uuid,uuid,jsonb) from public,anon,authenticated,service_role;

-- Lock all required balance rows before checking shortages. No other sale can
-- consume those balances between validation and the existing ledger engine.
create function private.assert_order_inventory(p_order uuid) returns void language plpgsql set search_path='' as $$
declare plan private.order_inventory_plans; ingredient uuid; shortages jsonb;
begin
 select * into plan from private.order_inventory_plans where order_id=p_order;
 if not found then raise exception 'RECIPE_MISSING'; end if;
 for ingredient in select distinct (i->>'item_id')::uuid from jsonb_array_elements(plan.lines) l cross join lateral jsonb_array_elements(l->'ingredients') i order by 1 loop
  if not exists(select 1 from public.inventory_items where organization_id=plan.organization_id and id=ingredient and active) then raise exception 'INVALID_INGREDIENT'; end if;
  insert into public.stock_balances(organization_id,branch_id,item_id) values(plan.organization_id,plan.branch_id,ingredient) on conflict do nothing;
  perform 1 from public.stock_balances where organization_id=plan.organization_id and branch_id=plan.branch_id and item_id=ingredient for update;
 end loop;
 shortages=private.order_inventory_shortages(plan.organization_id,plan.branch_id,plan.lines);
 if jsonb_array_length(shortages)>0 then raise exception 'INSUFFICIENT_STOCK' using detail=shortages::text; end if;
end $$;
revoke all on function private.assert_order_inventory(uuid) from public,anon,authenticated,service_role;

-- This is the existing order-event path; completion, verification and
-- preparation still happen in the same atomic transaction as inventory.
create or replace function private.order_inventory_event() returns trigger language plpgsql security definer set search_path='' as $$
declare o public.orders; org uuid; fulfillment text; enabled boolean;
begin
 if new.event not in ('created','status_changed') or new.new_state not in ('awaiting_receipt','new','accepted','preparing','completed') then return new; end if;
 select * into o from public.orders where id=new.order_id;
 if not found or o.status<>new.new_state then raise exception 'INVALID_TRANSITION'; end if;
 select b.organization_id into org from public.organization_branches b where b.branch_id=o.branch_id and b.active;
 if org is null then raise exception 'INVALID_BRANCH'; end if;
 if new.actor_id is not null and not exists(select 1 from public.organization_memberships m where m.organization_id=org and m.user_id=new.actor_id and m.active and (m.all_branches or exists(select 1 from public.membership_branches b where b.organization_id=m.organization_id and b.user_id=m.user_id and b.branch_id=o.branch_id))) then raise exception 'FORBIDDEN'; end if;
 select count(*)=2 into enabled from public.feature_entitlements e where e.organization_id=org and e.feature in ('inventory','recipes') and e.enabled and (e.valid_until is null or e.valid_until>now());
 if not enabled and not exists(select 1 from private.order_inventory_plans where order_id=o.id) then raise exception 'INVENTORY_UNAVAILABLE'; end if;
 fulfillment=case o.fulfillment when 'delivery' then 'delivery' when 'takeaway' then 'collection' else 'counter' end;
 perform private.order_inventory_plan(o.id,org,o.branch_id,fulfillment);
 if not exists(select 1 from public.order_inventory_costs where order_id=o.id) then
  perform private.assert_order_inventory(o.id);
  if new.new_state in ('preparing','completed') then perform private.consume_order_inventory(o.id,new.actor_id); end if;
 end if;
 return new;
end $$;

-- Staff-only availability. Catalog preview is batched; cart preview resolves
-- exactly the supplied variants/modifiers and sums shared ingredients.
create function private.counter_inventory_status(p_branch uuid,p_items jsonb default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare org uuid; candidate record; l jsonb; resolved jsonb; lines jsonb='[]'; result jsonb='[]'; shortages jsonb; issue text; qty integer;
begin
 select organization_id into org from public.organization_branches where branch_id=p_branch and active;
 if org is null or not private.organization_can(org,'availability.read',p_branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if (select count(*) from public.feature_entitlements where organization_id=org and feature in ('inventory','recipes') and enabled and (valid_until is null or valid_until>now()))<>2 then raise exception 'INVENTORY_UNAVAILABLE'; end if;
 if p_items is null then
  for candidate in select p.id product_id,v.id variant_id
   from public.products p left join public.variants v on v.product_id=p.id
   where p.active and p.available and p.deleted_at is null and (v.id is null or v.available)
   and not exists(select 1 from public.branch_availability b where b.branch_id=p_branch and b.product_id=p.id and not b.available)
   order by p.id,v.id loop
   issue=null; shortages='[]';
   begin
    resolved=private.order_line_inventory(org,candidate.product_id,candidate.variant_id,'[]',1,'counter');
    shortages=private.order_inventory_shortages(org,p_branch,jsonb_build_array(resolved));
   exception when raise_exception then issue=sqlerrm;
   end;
   result=result||jsonb_build_array(jsonb_build_object('product_id',candidate.product_id,'variant_id',candidate.variant_id,'available',issue is null and jsonb_array_length(shortages)=0,'issue',issue,'shortages',shortages));
  end loop;
  return result;
 end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>50 then raise exception 'INVALID_ITEMS'; end if;
 for l in select value from jsonb_array_elements(p_items) loop
  if coalesce(l->>'quantity','') !~ '^[0-9]{1,2}$' then raise exception 'INVALID_QUANTITY'; end if;
  qty=(l->>'quantity')::integer;
  if qty not between 1 and 99 or jsonb_typeof(l->'modifier_ids') is distinct from 'array' or jsonb_array_length(l->'modifier_ids')>12 then raise exception 'INVALID_ITEMS'; end if;
  if not exists(select 1 from public.products p where p.id=l->>'product_id' and p.active and p.available and p.deleted_at is null)
   or exists(select 1 from public.branch_availability b where b.branch_id=p_branch and b.product_id=l->>'product_id' and not available) then raise exception 'PRODUCT_UNAVAILABLE'; end if;
  if l->>'variant_id' is null and exists(select 1 from public.variants where product_id=l->>'product_id') then raise exception 'VARIANT_REQUIRED'; end if;
  if l->>'variant_id' is not null and not exists(select 1 from public.variants where product_id=l->>'product_id' and id=(l->>'variant_id')::uuid and available) then raise exception 'INVALID_VARIANT'; end if;
  if exists(select 1 from jsonb_array_elements_text(l->'modifier_ids') m where not exists(select 1 from public.product_modifiers pm join public.modifiers mo on mo.id=pm.modifier_id where pm.product_id=l->>'product_id' and mo.id=m.value::uuid and mo.available))
    or (select count(*)<>count(distinct value) from jsonb_array_elements_text(l->'modifier_ids')) then raise exception 'INVALID_MODIFIER'; end if;
  begin
   resolved=private.order_line_inventory(org,l->>'product_id',(l->>'variant_id')::uuid,l->'modifier_ids',qty,'counter');
   lines=lines||jsonb_build_array(resolved);
  exception when raise_exception then
   return jsonb_build_object('available',false,'issue',sqlerrm,'product_id',l->>'product_id','shortages','[]'::jsonb);
  end;
 end loop;
 shortages=private.order_inventory_shortages(org,p_branch,lines);
 return jsonb_build_object('available',jsonb_array_length(shortages)=0,'issue',null,'shortages',shortages);
end $$;
revoke all on function private.counter_inventory_status(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.counter_inventory_status(uuid,jsonb) to authenticated;
create function public.counter_inventory_status(p_branch uuid,p_items jsonb default null) returns jsonb
language sql stable security invoker set search_path='' as $$select private.counter_inventory_status(p_branch,p_items)$$;
revoke all on function public.counter_inventory_status(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.counter_inventory_status(uuid,jsonb) to authenticated;

-- Temporarily pause public checkout at the authoritative quote boundary;
-- create calls this same function before any order/payment write.
alter function public.bareeq_quote(jsonb) rename to bareeq_quote_before_checkout_pause;
alter function public.bareeq_quote_before_checkout_pause(jsonb) set schema private;
revoke all on function private.bareeq_quote_before_checkout_pause(jsonb) from public,anon,authenticated;
grant execute on function private.bareeq_quote_before_checkout_pause(jsonb) to service_role;
create function public.bareeq_quote(p jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p->>'source' is distinct from 'cashier' then raise exception 'ONLINE_CHECKOUT_PAUSED'; end if;
 return private.bareeq_quote_before_checkout_pause(p);
end $$;
revoke all on function public.bareeq_quote(jsonb) from public,anon,authenticated;
grant execute on function public.bareeq_quote(jsonb) to service_role;
commit;
