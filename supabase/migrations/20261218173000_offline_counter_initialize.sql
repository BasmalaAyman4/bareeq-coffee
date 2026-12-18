begin;

-- The first eligible cashier to initialize a branch holds its allocation
-- until settlement. Repeated calls re-use the existing credential and lease.
create function public.bareeq_offline_initialize(
 p_org uuid,p_branch uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 lease private.offline_counter_leases;
 product record; ingredient record; item record; draft jsonb; quote jsonb; plan jsonb;
 candidates jsonb:='[]'; candidate jsonb; needs jsonb:='{}'; cap jsonb:='{}';
 required numeric; available numeric; allowed boolean; count_options integer:=0;
begin
 if p_installation is null or coalesce(p_hash,'') !~ '^[0-9a-f]{64}$'
 or public.bareeq_staff(p_user,p_session) is distinct from 'cashier'
 or not exists(
  select 1 from public.organization_memberships m
  join public.organization_branches ob on ob.organization_id=m.organization_id and ob.branch_id=p_branch and ob.active
  join public.organizations o on o.id=m.organization_id and o.status='active'
  join public.branches b on b.id=p_branch and b.active
  where m.organization_id=p_org and m.user_id=p_user and m.role='cashier' and m.active and not m.must_change_password
  and (m.all_branches or exists(select 1 from public.membership_branches mb
    where mb.organization_id=p_org and mb.user_id=p_user and mb.branch_id=p_branch))
 ) then raise exception 'FORBIDDEN' using errcode='42501'; end if;

 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':offline:'||p_branch::text,0));
 select * into lease from private.offline_counter_leases
 where organization_id=p_org and branch_id=p_branch and closed_at is null for update;
 if found then
  if lease.installation_id<>p_installation or lease.employee_id<>p_user then
   raise exception 'OFFLINE_BRANCH_DEVICE_IN_USE';
  end if;
  return public.bareeq_offline_workspace(lease.id,p_installation,p_hash,p_user,p_session);
 end if;

 -- Only server-resolved, priced base configurations are eligible initially.
 -- A failed recipe or quote leaves that product online-only.
 for product in
  select p.id from public.organization_products op join public.products p on p.id=op.product_id
   where op.organization_id=p_org and p.active and p.available and p.deleted_at is null
   and not exists(select 1 from public.variants v where v.product_id=p.id and v.available)
   order by p.id limit 100
 loop
  begin
   draft=jsonb_build_object('branch_id',p_branch,'source','cashier','fulfillment','counter','payment_method','cash',
     'items',jsonb_build_array(jsonb_build_object('product_id',product.id,'quantity',1,'modifier_ids','[]'::jsonb)));
   plan=private.offline_counter_plan(p_org,draft->'items');
   if jsonb_array_length(plan#>'{0,ingredients}')=0 then continue; end if;
   quote=public.bareeq_quote(draft);
   candidates=candidates||jsonb_build_array(jsonb_build_object('draft',draft,'plan',plan,'quote',quote));
  exception when raise_exception then
   continue;
  end;
 end loop;
 -- Lock the same inventory rows and in the same order as sale replay.
 for item in select b.item_id,b.quantity,b.reserved_quantity,i.base_unit
  from public.stock_balances b join public.inventory_items i on i.id=b.item_id and i.organization_id=b.organization_id
  where b.organization_id=p_org and b.branch_id=p_branch and i.active order by b.item_id for update of b
 loop
  available=(item.quantity-item.reserved_quantity)/10;
  if item.base_unit='piece' then available=trunc(available); else available=trunc(available,6); end if;
  cap=jsonb_set(cap,array[item.item_id::text],to_jsonb(available));
 end loop;

 insert into private.offline_counter_leases(organization_id,branch_id,employee_id,installation_id,expires_at)
 values(p_org,p_branch,p_user,p_installation,now()+interval '8 hours') returning * into lease;
 for candidate in select value from jsonb_array_elements(candidates) loop
  allowed=true;
  for ingredient in select value->>'item_id' id,(value->>'quantity')::numeric qty
    from jsonb_array_elements(candidate#>'{plan,0,ingredients}')
  loop
   required=coalesce((needs->>ingredient.id)::numeric,0)+ingredient.qty;
   if required>coalesce((cap->>ingredient.id)::numeric,0) then allowed=false; exit; end if;
  end loop;
  if not allowed then continue; end if;
  for ingredient in select value->>'item_id' id,(value->>'quantity')::numeric qty
    from jsonb_array_elements(candidate#>'{plan,0,ingredients}')
  loop
   needs=jsonb_set(needs,array[ingredient.id],to_jsonb(coalesce((needs->>ingredient.id)::numeric,0)+ingredient.qty));
  end loop;
  insert into private.offline_counter_snapshots(lease_id,order_draft,quote_hash,total_minor,recipe_plan)
  values(lease.id,candidate->'draft',candidate#>>'{quote,quote_hash}',(candidate#>>'{quote,total_minor}')::bigint,candidate->'plan');
  count_options=count_options+1;
 end loop;
 if count_options=0 then raise exception 'OFFLINE_ALLOCATION_UNAVAILABLE'; end if;
 for ingredient in select key::uuid id,value::numeric qty from jsonb_each_text(needs) order by key::uuid loop
  update public.stock_balances set reserved_quantity=reserved_quantity+ingredient.qty
  where organization_id=p_org and branch_id=p_branch and item_id=ingredient.id;
  insert into private.offline_counter_allocations values(lease.id,ingredient.id,ingredient.qty);
 end loop;
 insert into private.offline_counter_device_bindings(lease_id,credential_hash,bound_by) values(lease.id,p_hash,p_user);
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
 values(p_org,p_user,'offline_counter.initialized',jsonb_build_object('lease_id',lease.id,'installation_id',p_installation,'allocated',needs));
 return public.bareeq_offline_workspace(lease.id,p_installation,p_hash,p_user,p_session);
end $$;
revoke all on function public.bareeq_offline_initialize(uuid,uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_offline_initialize(uuid,uuid,uuid,text,uuid,uuid) to service_role;
commit;
