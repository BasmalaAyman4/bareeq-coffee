begin;

alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check check(kind in ('opening','purchase_receipt','purchase_return','waste','adjustment','order_consumption'));
alter table public.stock_movements add column order_id uuid references public.orders(id);
alter table public.stock_movements add constraint stock_movement_order_reference check((kind='order_consumption' and order_id is not null and order_id=reference_id) or (kind<>'order_consumption' and order_id is null));
create index stock_movements_order on public.stock_movements(order_id) where order_id is not null;

-- The plan freezes recipe versions and ingredient quantities when the order
-- is created; the cost snapshot freezes actual weighted average at consumption.
create table private.order_inventory_plans (
 order_id uuid primary key references public.orders(id), organization_id uuid not null, branch_id uuid not null,
 lines jsonb not null check(jsonb_typeof(lines)='array'), created_at timestamptz not null default now(),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
alter table private.order_inventory_plans enable row level security;
revoke all on private.order_inventory_plans from public,anon,authenticated;
create trigger immutable_order_inventory_plans before update or delete on private.order_inventory_plans for each row execute function private.inventory_immutable();
create table public.order_inventory_costs (
 order_id uuid primary key references public.orders(id), organization_id uuid not null, branch_id uuid not null,
 cost_minor numeric(24,6) not null check(cost_minor>=0), ingredients jsonb not null, line_costs jsonb not null,
 consumed_at timestamptz not null default now(),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
create index order_inventory_costs_period on public.order_inventory_costs(organization_id,branch_id,consumed_at);
alter table public.order_inventory_costs enable row level security;
revoke all on public.order_inventory_costs from public,anon,authenticated;
grant select on public.order_inventory_costs to authenticated;
create policy order_inventory_cost_read on public.order_inventory_costs for select to authenticated using(private.organization_can(organization_id,'reports.read',branch_id));
create trigger immutable_order_inventory_costs before update or delete on public.order_inventory_costs for each row execute function private.inventory_immutable();

-- Single stock primitive shared with all existing purchase/count/waste paths.
-- The trusted order event supplies the validated staff actor; ordinary stock
-- commands still derive their actor from auth.uid(). No browser can call it.
create function private.inventory_move_as(p_org uuid,p_branch uuid,p_item uuid,p_kind text,p_quantity numeric,p_incoming_value numeric,p_ref uuid,p_reason text,p_actor uuid)
returns uuid language plpgsql set search_path='' as $$
declare b public.stock_balances; cost numeric; movement uuid;
begin
 if p_actor is null then raise exception 'FORBIDDEN'; end if;
 if p_quantity is null or p_quantity=0 or abs(p_quantity)>=100000000000 or p_quantity::text in ('NaN','Infinity','-Infinity') or (p_kind='order_consumption' and p_quantity<>round(p_quantity,6)) then raise exception 'INVALID_QUANTITY'; end if;
 if exists(select 1 from public.inventory_items where organization_id=p_org and id=p_item and base_unit='piece') and p_quantity<>trunc(p_quantity) then raise exception 'WHOLE_PIECES_REQUIRED'; end if;
 insert into public.stock_balances(organization_id,branch_id,item_id) values(p_org,p_branch,p_item) on conflict do nothing;
 select * into b from public.stock_balances where organization_id=p_org and branch_id=p_branch and item_id=p_item for update;
 if b.quantity-b.reserved_quantity+p_quantity<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
 if p_quantity>0 then
  if p_incoming_value is null or p_incoming_value<0 or p_incoming_value>=1000000000000000 then raise exception 'INVALID_COST'; end if;
  cost=round(p_incoming_value,6);
 else
  cost=case when -p_quantity=b.quantity then -b.value_minor else -round((-p_quantity)*b.value_minor/nullif(b.quantity,0),6) end;
 end if;
 insert into public.stock_movements(organization_id,branch_id,item_id,kind,quantity_change,value_change_minor,reference_id,reason,actor_id,order_id)
 values(p_org,p_branch,p_item,p_kind,p_quantity,cost,p_ref,p_reason,p_actor,case when p_kind='order_consumption' then p_ref end) returning id into movement;
 update public.stock_balances set quantity=quantity+p_quantity,value_minor=value_minor+cost,updated_at=now() where organization_id=p_org and branch_id=p_branch and item_id=p_item;
 return movement;
end $$;
revoke all on function private.inventory_move_as(uuid,uuid,uuid,text,numeric,numeric,uuid,text,uuid) from public,anon,authenticated,service_role;
create or replace function private.inventory_move(p_org uuid,p_branch uuid,p_item uuid,p_kind text,p_quantity numeric,p_incoming_value numeric,p_ref uuid,p_reason text)
returns uuid language sql set search_path='' as $$select private.inventory_move_as(p_org,p_branch,p_item,p_kind,p_quantity,p_incoming_value,p_ref,p_reason,auth.uid())$$;
revoke all on function private.inventory_move(uuid,uuid,uuid,text,numeric,numeric,uuid,text) from public,anon,authenticated;

create function private.order_recipe(p_org uuid,p_product text,p_variant uuid,p_modifier uuid,p_fulfillment text) returns public.recipe_versions
language sql stable set search_path='' as $$
 select r.* from public.recipe_versions r where r.organization_id=p_org and r.product_id=p_product and r.modifier_id is not distinct from p_modifier
 and (r.variant_id is null or r.variant_id=p_variant) and r.fulfillment in ('all',p_fulfillment)
 order by (r.variant_id is not null) desc,(r.fulfillment=p_fulfillment) desc,r.version desc limit 1
$$;
revoke all on function private.order_recipe(uuid,text,uuid,uuid,text) from public,anon,authenticated,service_role;

create function private.order_inventory_plan(p_order uuid,p_org uuid,p_branch uuid,p_fulfillment text) returns void
language plpgsql set search_path='' as $$
declare oi public.order_items; modifier public.order_item_modifiers; recipe public.recipe_versions; extra public.recipe_versions;
 ingredient jsonb; key text; replacement text; quantity numeric; per_unit jsonb; base_per_unit jsonb; additions jsonb; replaced text[]; recipe_ids jsonb; lines jsonb='[]'; ingredients jsonb; item public.inventory_items;
begin
 if exists(select 1 from private.order_inventory_plans where order_id=p_order) then return; end if;
 -- Same lock as recipe.save; one order cannot observe mid-save recipe changes.
 for key in select distinct product_id from public.order_items where order_id=p_order order by product_id loop
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||'recipe:'||key,0));
 end loop;
 for oi in select * from public.order_items where order_id=p_order order by id loop
  if not exists(select 1 from public.organization_products where organization_id=p_org and product_id=oi.product_id) then raise exception 'RECIPE_MISSING'; end if;
  recipe=private.order_recipe(p_org,oi.product_id,oi.variant_id,null,p_fulfillment);
  if recipe.id is null then raise exception 'RECIPE_MISSING' using detail=oi.product_name; end if;
  per_unit='{}'; recipe_ids=jsonb_build_array(recipe.id);
  if recipe.tracked then
   if jsonb_array_length(recipe.ingredients)=0 then raise exception 'RECIPE_INCOMPLETE'; end if;
   for ingredient in select value from jsonb_array_elements(recipe.ingredients) loop
    key=ingredient->>'item_id'; per_unit=jsonb_set(per_unit,array[key],ingredient->'quantity');
   end loop;
  end if;
  base_per_unit=per_unit; additions='{}'; replaced=array[]::text[];
  for modifier in select * from public.order_item_modifiers where item_id=oi.id order by modifier_id,id loop
   extra=private.order_recipe(p_org,oi.product_id,oi.variant_id,modifier.modifier_id,p_fulfillment);
   if extra.id is null then
    if recipe.tracked then raise exception 'MODIFIER_RECIPE_MISSING' using detail=modifier.name; end if;
    continue;
   end if;
   recipe_ids=recipe_ids||jsonb_build_array(extra.id);
   for ingredient in select value from jsonb_array_elements(extra.ingredients) loop
    key=ingredient->>'item_id'; replacement=ingredient->>'replaces_item_id';
    if replacement is not null then
     if not (base_per_unit ? replacement) or replacement=any(replaced) then raise exception 'INVALID_REPLACEMENT'; end if;
     replaced=array_append(replaced,replacement);
     per_unit=per_unit-replacement;
    end if;
    quantity=coalesce((additions->>key)::numeric,0)+(ingredient->>'quantity')::numeric;
    additions=jsonb_set(additions,array[key],to_jsonb(quantity));
   end loop;
  end loop;
  for key,quantity in select e.key,(e.value#>>'{}')::numeric from jsonb_each(additions) e loop
   per_unit=jsonb_set(per_unit,array[key],to_jsonb(coalesce((per_unit->>key)::numeric,0)+quantity));
  end loop;
  ingredients='[]';
  for key,quantity in select e.key,(e.value#>>'{}')::numeric from jsonb_each(per_unit) e order by e.key loop
   select * into item from public.inventory_items where organization_id=p_org and id=key::uuid and active;
   if not found then raise exception 'INVALID_INGREDIENT'; end if;
   quantity=quantity*oi.quantity;
   if quantity<=0 or quantity<>round(quantity,6) or (item.base_unit='piece' and quantity<>trunc(quantity)) then raise exception 'INVALID_QUANTITY'; end if;
   ingredients=ingredients||jsonb_build_array(jsonb_build_object('item_id',item.id,'name',item.name,'base_unit',item.base_unit,'quantity',quantity));
  end loop;
  lines=lines||jsonb_build_array(jsonb_build_object('order_item_id',oi.id,'product_id',oi.product_id,'ordered_quantity',oi.quantity,'recipe_ids',recipe_ids,'ingredients',ingredients));
 end loop;
 if jsonb_array_length(lines)=0 then raise exception 'INVALID_ITEMS'; end if;
 insert into private.order_inventory_plans(order_id,organization_id,branch_id,lines) values(p_order,p_org,p_branch,lines);
end $$;
revoke all on function private.order_inventory_plan(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

create function private.consume_order_inventory(p_order uuid,p_actor uuid) returns void
language plpgsql set search_path='' as $$
declare o public.orders; plan private.order_inventory_plans; ingredient record; mv public.stock_movements; movement uuid; costs jsonb='[]'; line_costs jsonb;
begin
 select * into o from public.orders where id=p_order for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if exists(select 1 from public.order_inventory_costs where order_id=p_order) then return; end if;
 select * into plan from private.order_inventory_plans where order_id=p_order;
 if not found or plan.branch_id<>o.branch_id then raise exception 'RECIPE_MISSING'; end if;
 if p_actor is null or not exists(select 1 from public.organization_memberships m where m.organization_id=plan.organization_id and m.user_id=p_actor and m.active and (m.all_branches or exists(select 1 from public.membership_branches b where b.organization_id=m.organization_id and b.user_id=m.user_id and b.branch_id=plan.branch_id))) then raise exception 'FORBIDDEN'; end if;
 if o.payment_method='instapay' and not exists(select 1 from public.payments where order_id=p_order and status='verified') then raise exception 'PAYMENT_NOT_VERIFIED'; end if;
 if o.source='cashier' and not exists(select 1 from public.payments where order_id=p_order and status='collected') then raise exception 'PAYMENT_NOT_VERIFIED'; end if;
 -- Lock/update balances in deterministic ingredient order. One shortage rolls
 -- back the entire transaction, including the order, payment and all movements.
 for ingredient in select (i->>'item_id')::uuid item_id,sum((i->>'quantity')::numeric) quantity from jsonb_array_elements(plan.lines) l cross join lateral jsonb_array_elements(l->'ingredients') i group by 1 order by 1 loop
  if not exists(select 1 from public.inventory_items where organization_id=plan.organization_id and id=ingredient.item_id and active) then raise exception 'INVALID_INGREDIENT'; end if;
  movement=private.inventory_move_as(plan.organization_id,plan.branch_id,ingredient.item_id,'order_consumption',-ingredient.quantity,null,o.id,'Order #'||o.number,p_actor);
  select * into mv from public.stock_movements where id=movement;
  costs=costs||jsonb_build_array(jsonb_build_object('item_id',ingredient.item_id,'quantity',ingredient.quantity,'cost_minor',-mv.value_change_minor,'unit_cost_minor',-mv.value_change_minor/ingredient.quantity,'movement_id',movement));
 end loop;
 -- Allocate the exact historical ingredient cost to order lines; the last
 -- line receives the residual at six-decimal ledger precision.
 with per_line as (
  select (l->>'order_item_id')::uuid order_item_id,(i->>'item_id')::uuid item_id,(i->>'quantity')::numeric quantity
  from jsonb_array_elements(plan.lines) l cross join lateral jsonb_array_elements(l->'ingredients') i
 ), allocations as (
  select p.*, (c->>'cost_minor')::numeric total_cost, trunc((c->>'cost_minor')::numeric*p.quantity/(c->>'quantity')::numeric,6) part,
   row_number() over(partition by p.item_id order by p.order_item_id desc) last_rank
  from per_line p join lateral jsonb_array_elements(costs) c on (c->>'item_id')::uuid=p.item_id
 ), adjusted as (
  select order_item_id,item_id,quantity,case when last_rank=1 then total_cost-sum(part) over(partition by item_id)+part else part end cost_minor from allocations
 ) select coalesce(jsonb_agg(to_jsonb(t) order by order_item_id,item_id),'[]') into line_costs from adjusted t;
 insert into public.order_inventory_costs(order_id,organization_id,branch_id,cost_minor,ingredients,line_costs)
 values(p_order,plan.organization_id,plan.branch_id,coalesce((select sum((c->>'cost_minor')::numeric) from jsonb_array_elements(costs)c),0),costs,line_costs);
end $$;
revoke all on function private.consume_order_inventory(uuid,uuid) from public,anon,authenticated,service_role;

-- Existing create and transition RPCs insert the final verified event after
-- items, modifiers and payments. The trigger runs in their same transaction.
create function private.order_inventory_event() returns trigger language plpgsql security definer set search_path='' as $$
declare o public.orders; org uuid; fulfillment text; enabled boolean;
begin
 if new.event not in ('created','status_changed') or new.new_state not in ('awaiting_receipt','new','preparing','completed') then return new; end if;
 select * into o from public.orders where id=new.order_id;
 if not found or o.status<>new.new_state then raise exception 'INVALID_TRANSITION'; end if;
 select b.organization_id into org from public.organization_branches b where b.branch_id=o.branch_id and b.active;
 if org is null then raise exception 'INVALID_BRANCH'; end if;
 select count(*)=2 into enabled from public.feature_entitlements e where e.organization_id=org and e.feature in ('inventory','recipes') and e.enabled and (e.valid_until is null or e.valid_until>now());
 if not enabled and not exists(select 1 from private.order_inventory_plans where order_id=o.id) then return new; end if;
 fulfillment=case o.fulfillment when 'delivery' then 'delivery' when 'takeaway' then 'collection' else 'counter' end;
 perform private.order_inventory_plan(o.id,org,o.branch_id,fulfillment);
 if new.new_state in ('preparing','completed') then perform private.consume_order_inventory(o.id,new.actor_id); end if;
 return new;
end $$;
revoke all on function private.order_inventory_event() from public,anon,authenticated,service_role;
create trigger order_inventory_event after insert on public.order_events for each row execute function private.order_inventory_event();

-- Only the movement view changes: scoped aggregate, reference search and
-- historical cost. All other inventory queries retain their existing behavior.
alter function private.inventory_read(uuid,uuid,text,integer,text,uuid,text) rename to inventory_read_base;
create function private.inventory_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rows jsonb; total bigint; net numeric; skip integer;
begin
 if p_view<>'movements' then return private.inventory_read_base(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter); end if;
 if p_branch is null or not private.inventory_enabled(p_org) or not private.organization_can(p_org,'inventory.read',p_branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_page is null or p_page not between 1 and 1000000 or p_search is null or length(p_search)>120 or p_filter is null or p_filter not in ('','opening','purchase_receipt','purchase_return','waste','adjustment','order_consumption') then raise exception 'INVALID_FILTER'; end if;
 skip=(p_page-1)*20;
 select count(*),coalesce(sum(m.value_change_minor),0) into total,net from public.stock_movements m join public.inventory_items i on i.id=m.item_id
 where m.organization_id=p_org and m.branch_id=p_branch and (p_id is null or m.item_id=p_id) and (p_filter='' or m.kind=p_filter) and (i.name||' '||i.name_ar||' '||i.sku||' '||m.reason||' '||coalesce(m.order_id::text,'')) ilike '%'||p_search||'%';
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select m.*,i.name,i.name_ar,i.base_unit,b.name branch_name,o.number order_number from public.stock_movements m join public.inventory_items i on i.id=m.item_id join public.branches b on b.id=m.branch_id left join public.orders o on o.id=m.order_id
 where m.organization_id=p_org and m.branch_id=p_branch and (p_id is null or m.item_id=p_id) and (p_filter='' or m.kind=p_filter) and (i.name||' '||i.name_ar||' '||i.sku||' '||m.reason||' '||coalesce(m.order_id::text,'')) ilike '%'||p_search||'%' order by m.created_at desc,m.id limit 20 offset skip)t;
 return jsonb_build_object('rows',rows,'total',total,'page',p_page,'page_size',20,'net_value_minor',net::text);
end $$;
revoke all on function private.inventory_read(uuid,uuid,text,integer,text,uuid,text) from public,anon;
grant execute on function private.inventory_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
create or replace function public.inventory_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb language sql stable security invoker set search_path='' as $$select private.inventory_read(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter)$$;
revoke all on function private.inventory_read_base(uuid,uuid,text,integer,text,uuid,text) from public,anon,authenticated;
-- Preserve the requested counter/takeaway/dine-in fulfillment on the live RPC.
create or replace function public.bareeq_create(p jsonb,p_key uuid,p_token_hash text,p_user uuid default null,p_session uuid default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare q jsonb; old private.order_keys; o public.orders; l jsonb; m jsonb; item uuid; role_name text; initial text; payload_hash text=md5((p-'quote_hash')::text); effective_fulfillment text; effective_customer text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into old from private.order_keys where key=p_key;
 if found then
  if old.token_hash<>p_token_hash or old.payload_hash<>payload_hash then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  select * into o from public.orders where id=old.order_id;
  return to_jsonb(o);
 end if;
 if p->>'source'<>'web' then
  role_name=public.bareeq_staff(p_user,p_session);
  if role_name is null or role_name not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
 end if;
 if p->>'source' not in ('web','cashier') then raise exception 'INVALID_ORDER'; end if;
 if (p->>'source'='web' and (p->>'payment_method' not in ('cash','instapay') or p->>'fulfillment' not in ('takeaway','dine_in','delivery'))) or (p->>'source'='cashier' and (p->>'payment_method' not in ('cash','card') or p->>'fulfillment' not in ('counter','takeaway','dine_in'))) then raise exception 'INVALID_PAYMENT_METHOD'; end if;
 if p->>'table_id' is not null and not exists(select 1 from public.cafe_tables where id=(p->>'table_id')::uuid and branch_id=(p->>'branch_id')::uuid and active) then raise exception 'INVALID_TABLE'; end if;
 q=public.bareeq_quote(p);
 if p->>'quote_hash' is distinct from q->>'quote_hash' then return jsonb_build_object('price_changed',true,'quote',q); end if;
 if p->>'payment_method'='instapay' and nullif(q->>'instapay_details','') is null then raise exception 'INSTAPAY_NOT_CONFIGURED'; end if;
 initial=case when p->>'source'='cashier' then 'completed' when p->>'payment_method'='instapay' then 'awaiting_receipt' else 'new' end;
 effective_fulfillment=case when p->>'source'='cashier' and p->>'fulfillment' not in ('counter','takeaway','dine_in') then 'counter' else p->>'fulfillment' end;
 effective_customer=case when p->>'source'='cashier' then 'Walk-in customer' else trim(p->>'customer_name') end;
 insert into public.orders(branch_id,source,fulfillment,table_id,customer_name,phone,notes,status,payment_method,total_minor,delivery_minor,delivery_address,created_by,completed_at)
 values((p->>'branch_id')::uuid,p->>'source',effective_fulfillment,(p->>'table_id')::uuid,effective_customer,case when p->>'source'='cashier' then '' else coalesce(p->>'phone','') end,case when p->>'source'='cashier' then '' else coalesce(p->>'notes','') end,initial,p->>'payment_method',(q->>'total_minor')::bigint,coalesce((q->>'delivery_minor')::integer,0),case when p->>'fulfillment'='delivery' then trim(p->>'address') else null end,p_user,case when p->>'source'='cashier' then now() else null end) returning * into o;
 for l in select value from jsonb_array_elements(q->'lines') loop
  insert into public.order_items(order_id,product_id,variant_id,product_name,variant_name,quantity,unit_minor,line_minor) values(o.id,l->>'product_id',(l->>'variant_id')::uuid,l->>'product_name',l->>'variant_name',(l->>'quantity')::integer,(l->>'unit_minor')::bigint,(l->>'line_minor')::bigint) returning id into item;
  for m in select value from jsonb_array_elements(l->'modifiers') loop
   insert into public.order_item_modifiers(item_id,modifier_id,name,price_minor) values(item,(m->>'id')::uuid,m->>'name',(m->>'price_minor')::integer);
  end loop;
 end loop;
 insert into public.payments(order_id,method,status,amount_minor,verified_by,verified_at) values(o.id,o.payment_method,case when p->>'source'='cashier' then 'collected' when o.payment_method in ('cash','card') then 'unpaid' else 'pending' end,o.total_minor,case when p->>'source'='cashier' then p_user else null end,case when p->>'source'='cashier' then now() else null end);
 insert into private.order_keys values(p_key,p_token_hash,payload_hash,o.id);
 insert into public.order_events(order_id,actor_id,event,new_state) values(o.id,p_user,'created',initial);
 if initial='new' then
  insert into public.notification_outbox(order_id,audience,event) values(o.id,'cashier','actionable');
  insert into public.integration_outbox(order_id,event) values(o.id,'order.confirmed');
 end if;
 return to_jsonb(o);
end $$;

revoke all on function public.bareeq_create(jsonb,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.bareeq_create(jsonb,uuid,text,uuid,uuid) to service_role;

-- Include actual historic consumption cost separately from cash collections.
-- Only confirmed payment records are cash collections; order state is not payment proof.
-- Cancelled orders with retained collected funds remain collections until an explicit refund exists.
CREATE OR REPLACE FUNCTION public.bareeq_report(p_day date, p_branch uuid, p_user uuid, p_session uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare result jsonb; tz text;
begin
 if public.bareeq_staff(p_user,p_session) is distinct from 'founder' then raise exception 'FORBIDDEN'; end if;
 select timezone into tz from public.branches where id=p_branch;
 if tz is null then raise exception 'INVALID_BRANCH'; end if;

 select jsonb_build_object('day',p_day,'timezone',tz,
  'counter_count',count(*) filter(where source='cashier' and status not in ('cancelled','payment_rejected')),
  'web_count',count(*) filter(where source='web' and status not in ('cancelled','payment_rejected','awaiting_receipt')),
  'order_count',count(*),'completed_count',count(*) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt')),
  'cancelled_count',count(*) filter(where status in ('cancelled','payment_rejected')),
  'revenue_minor',coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt')),0),
  'average_minor',coalesce(avg(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt')),0),
  'cash_minor',coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt') and payment_method='cash'),0),
  'instapay_minor',coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt') and payment_method='instapay'),0),
  'online_minor',coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt') and source='web'),0),
  'dine_in_minor',coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt') and source<>'web' and fulfillment='dine_in'),0),
  'takeaway_minor',coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt') and source<>'web' and fulfillment='takeaway'),0))
 into result from public.orders where branch_id=p_branch
 and (created_at at time zone tz)::date = p_day;

 select result || jsonb_build_object(
  'collected_minor',coalesce(sum(p.amount_minor),0),
  'collected_cash_minor',coalesce(sum(p.amount_minor) filter(where p.method='cash'),0),
  'collected_card_minor',coalesce(sum(p.amount_minor) filter(where p.method='card'),0),
  'collected_instapay_minor',coalesce(sum(p.amount_minor) filter(where p.method='instapay'),0))
 into result from public.payments p join public.orders o on o.id=p.order_id
 where o.branch_id=p_branch
 and p.status in ('collected','verified')
 and p.verified_at >= (p_day::timestamp at time zone tz)
 and p.verified_at < ((p_day+1)::timestamp at time zone tz);

 return result || (select jsonb_build_object('inventory_consumption_minor',coalesce(sum(cost_minor),0)::text,'inventory_consumed_orders',count(*)) from public.order_inventory_costs where branch_id=p_branch and consumed_at >= (p_day::timestamp at time zone tz) and consumed_at < ((p_day+1)::timestamp at time zone tz)) || jsonb_build_object('top_products', (select coalesce(jsonb_agg(t),'[]') from (
 select i.product_name,sum(i.quantity) quantity,sum(i.line_minor) revenue_minor
 from public.order_items i join public.orders o on o.id=i.order_id
 where o.branch_id=p_branch and o.status not in ('cancelled','payment_rejected','awaiting_receipt')
 and (o.created_at at time zone tz)::date = p_day
 group by i.product_name order by sum(i.quantity) desc limit 10)t));
end $function$
;
revoke all on function public.bareeq_report(date,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_report(date,uuid,uuid,uuid) to service_role;
create index if not exists payments_confirmed_at on public.payments(verified_at,order_id) where status in ('collected','verified');
commit;
