begin;
create unique index stock_opening_once_per_branch on public.stock_movements(organization_id,branch_id,item_id) where kind='opening';
-- One authoritative entry transaction for the enhanced stock forms. Existing
-- purchase and formal count transactions continue using the same stock ledger.
create function private.stock_entry(p_org uuid,p_action text,p_key uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare branch uuid; item public.inventory_items; balance public.stock_balances;
 previous private.inventory_requests; permission_name text; factor numeric; units numeric;
 qty numeric; delta numeric; incoming numeric; unit_cost numeric; reason text; result jsonb; movement uuid;
begin
 if p_org is null or p_key is null or p_action is null then raise exception 'INVALID_REQUEST'; end if;
 permission_name=case p_action when 'opening' then 'inventory.adjust' when 'adjustment' then 'inventory.adjust' when 'waste' then 'waste.record' end;
 branch=(p->>'branch_id')::uuid;
 if permission_name is null or branch is null or not private.inventory_enabled(p_org) or not private.organization_can(p_org,permission_name,branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 perform private.inventory_keys(p,array['branch_id','item_id','quantity','unit_id','pack_size','unit_cost_minor','reason','notes','expected_quantity','expected_value_minor','confirmed']);
 if p->'confirmed' is distinct from 'true'::jsonb then raise exception 'CONFIRMATION_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
 select * into previous from private.inventory_requests where organization_id=p_org and key=p_key;
 if found then
  if previous.action<>'stock.entry.'||p_action or previous.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  return previous.response;
 end if;
 select * into item from public.inventory_items where organization_id=p_org and id=(p->>'item_id')::uuid and active for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 select u.base_factor into factor from public.measurement_units u join public.measurement_units b on b.id=item.base_unit where u.id=p->>'unit_id' and u.dimension=b.dimension;
 if factor is null then raise exception 'INCOMPATIBLE_UNIT'; end if;
 units=private.inventory_number(p,'pack_size',1);
 if units<=0 or units>1000000 or (units<>1 and (item.base_unit<>'piece' or units<>trunc(units))) then raise exception 'INVALID_PACK_SIZE'; end if;
 factor=factor*units;
 qty=private.inventory_number(p,'quantity')*factor;
 if qty<0 or qty>=100000000000 or qty<>round(qty,6) or (item.base_unit='piece' and qty<>trunc(qty)) then raise exception 'INVALID_QUANTITY'; end if;
 reason=trim(coalesce(p->>'reason',''));
 if length(reason) not between 1 and 120 or length(coalesce(p->>'notes',''))>350 then raise exception 'REASON_REQUIRED'; end if;
 if p_action='waste' and reason not in ('expired','prep_damage','storage_damage','order_error','spillage','other') then raise exception 'REASON_REQUIRED'; end if;
 insert into public.stock_balances(organization_id,branch_id,item_id) values(p_org,branch,item.id) on conflict do nothing;
 select * into balance from public.stock_balances where organization_id=p_org and branch_id=branch and item_id=item.id for update;
 -- Reject stale physical counts/valuations instead of silently changing their result.
 if p_action='adjustment' and (private.inventory_number(p,'expected_quantity') is distinct from balance.quantity or coalesce(p->>'expected_value_minor','') !~ '^[0-9]{1,15}(\.[0-9]{1,6})?$' or (p->>'expected_value_minor')::numeric is distinct from balance.value_minor) then raise exception 'STOCK_CHANGED'; end if;
 if p_action='opening' then
  if qty<=0 or exists(select 1 from public.stock_movements where organization_id=p_org and branch_id=branch and item_id=item.id) then raise exception 'OPENING_STOCK_ALREADY_RECORDED_OR_INVALID'; end if;
  unit_cost=private.inventory_number(p,'unit_cost_minor');
  if unit_cost<0 then raise exception 'INVALID_COST'; end if;
  delta=qty; incoming=private.inventory_number(p,'quantity')*unit_cost;
 elsif p_action='waste' then
  if qty<=0 then raise exception 'INVALID_QUANTITY'; end if;
  delta=-qty;
 else
  delta=qty-balance.quantity;
  if delta>0 then
   if balance.quantity>0 then incoming=delta*balance.value_minor/balance.quantity;
   else
    unit_cost=private.inventory_number(p,'unit_cost_minor');
    if unit_cost<0 then raise exception 'INVALID_COST'; end if;
    incoming=delta*unit_cost/factor;
   end if;
  end if;
  reason='Manual adjustment: '||reason;
 end if;
 if delta=0 then raise exception 'INVALID_QUANTITY'; end if;
 movement=private.inventory_move(p_org,branch,item.id,p_action,delta,incoming,p_key,left(reason||case when length(trim(coalesce(p->>'notes','')))>0 then ' — '||trim(p->>'notes') else '' end,500));
 select jsonb_build_object('id',m.id,'quantity_change',m.quantity_change,'value_change_minor',m.value_change_minor,'base_unit',item.base_unit,'factor',factor,'resulting_quantity',balance.quantity+delta) into result from public.stock_movements m where m.id=movement;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,auth.uid(),'inventory.stock_entry.'||p_action,jsonb_build_object('key',p_key,'input',p,'result',result));
 insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,'stock.entry.'||p_action,p,result);
 return result;
end $$;
revoke all on function private.stock_entry(uuid,text,uuid,jsonb) from public,anon;
grant execute on function private.stock_entry(uuid,text,uuid,jsonb) to authenticated;
create function public.stock_entry(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.stock_entry(p_org,p_action,p_key,p)$$;
revoke all on function public.stock_entry(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.stock_entry(uuid,text,uuid,jsonb) to authenticated;
commit;
