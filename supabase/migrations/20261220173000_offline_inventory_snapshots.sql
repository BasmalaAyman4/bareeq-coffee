begin;

alter table private.offline_counter_leases add column snapshot_only boolean not null default false;
drop index private.offline_counter_one_open_lease;
create unique index offline_counter_one_open_lease on private.offline_counter_leases(organization_id,branch_id) where closed_at is null and not snapshot_only;
create unique index offline_counter_open_snapshot_device on private.offline_counter_leases(organization_id,branch_id,employee_id,installation_id) where closed_at is null and snapshot_only;

create or replace function public.bareeq_offline_workspace(
 p_lease uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare lease private.offline_counter_leases;
begin
 lease=private.offline_bound_lease(p_lease,p_installation,p_hash,p_user,p_session);
 if lease.revoked_at is not null or lease.closed_at is not null or lease.expires_at<=now() then
  raise exception 'OFFLINE_LEASE_EXPIRED';
 end if;
 return jsonb_build_object(
  'version',1,'snapshotOnly',lease.snapshot_only,'leaseId',lease.id,'organizationId',lease.organization_id,'branchId',lease.branch_id,
  'employeeId',lease.employee_id,'installationId',lease.installation_id,
  'issuedAt',floor(extract(epoch from lease.issued_at)*1000),
  'expiresAt',floor(extract(epoch from lease.expires_at)*1000),
  'remaining',case when lease.snapshot_only then coalesce((select jsonb_object_agg(b.item_id,((b.quantity-b.reserved_quantity)*1000000)::numeric(26,0)::text) from public.stock_balances b join public.inventory_items i on i.id=b.item_id and i.organization_id=b.organization_id and i.active where b.organization_id=lease.organization_id and b.branch_id=lease.branch_id),'{}') else coalesce((select jsonb_object_agg(a.item_id,(a.quantity*1000000)::numeric(26,0)::text)
   from private.offline_counter_allocations a where a.lease_id=lease.id),'{}') end,
  'options',coalesce((select jsonb_agg(jsonb_build_object(
    'id',s.id,'item',s.order_draft#>'{items,0}','paymentMethod',s.order_draft->>'payment_method',
    'priceMinor',s.total_minor,'recipe',s.recipe_plan->0
   ) order by s.id) from private.offline_counter_snapshots s
   where s.lease_id=lease.id and jsonb_array_length(s.order_draft->'items')=1
    and s.order_draft#>>'{items,0,quantity}'='1'
    and not exists(select 1 from private.offline_counter_carts c where c.lease_id=lease.id and c.snapshot_id=s.id)),'[]')
 );
end $$;
create or replace function public.bareeq_offline_initialize(
 p_org uuid,p_branch uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 lease private.offline_counter_leases;
 product record; draft jsonb; quote jsonb; plan jsonb;
 candidates jsonb:='[]'; candidate jsonb; 
 count_options integer:=0;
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

 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':offline:'||p_branch::text||':'||p_user::text||':'||p_installation::text,0));
 select * into lease from private.offline_counter_leases
 where organization_id=p_org and branch_id=p_branch and closed_at is null and snapshot_only
 and installation_id=p_installation and employee_id=p_user for update;
 if found then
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
 insert into private.offline_counter_leases(organization_id,branch_id,employee_id,installation_id,expires_at,snapshot_only)
 values(p_org,p_branch,p_user,p_installation,now()+interval '8 hours',true) returning * into lease;
 for candidate in select value from jsonb_array_elements(candidates) loop
  insert into private.offline_counter_snapshots(lease_id,order_draft,quote_hash,total_minor,recipe_plan)
  values(lease.id,candidate->'draft',candidate#>>'{quote,quote_hash}',(candidate#>>'{quote,total_minor}')::bigint,candidate->'plan');
  count_options=count_options+1;
 end loop;
 if count_options=0 then raise exception 'OFFLINE_NO_ELIGIBLE_PRODUCTS'; end if;
 insert into private.offline_counter_device_bindings(lease_id,credential_hash,bound_by) values(lease.id,p_hash,p_user);
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
 values(p_org,p_user,'offline_counter.initialized',jsonb_build_object('lease_id',lease.id,'installation_id',p_installation));
 return public.bareeq_offline_workspace(lease.id,p_installation,p_hash,p_user,p_session);
end $$;
create or replace function private.offline_counter_replay(
 p_lease uuid,p_transaction uuid,p_snapshot uuid,p_collected bigint,p_occurred timestamptz,p_actor uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 lease private.offline_counter_leases; snapshot private.offline_counter_snapshots;
 prior private.offline_counter_replays; result jsonb; part record; issue text;
begin
 select * into lease from private.offline_counter_leases where id=p_lease for update;
 if not found or lease.employee_id is distinct from p_actor or public.bareeq_staff(p_actor,p_session) is distinct from 'cashier'
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into prior from private.offline_counter_replays where lease_id=p_lease and transaction_id=p_transaction;
 if found then
  if (prior.snapshot_id,prior.collected_minor,prior.occurred_at) is distinct from (p_snapshot,p_collected,p_occurred)
  then raise exception 'OFFLINE_IDEMPOTENCY_CONFLICT'; end if;
  return prior.result;
 end if;
 select * into snapshot from private.offline_counter_snapshots where lease_id=p_lease and id=p_snapshot;
 if not found or p_collected is null or p_collected<0 or p_occurred is null or not isfinite(p_occurred)
 then raise exception 'INVALID_OFFLINE_REPLAY'; end if;
 if p_occurred>now() or p_occurred<lease.issued_at or p_occurred>=lease.expires_at or lease.revoked_at is not null or lease.closed_at is not null
 then issue='OFFLINE_LEASE_REVIEW';
 elsif p_collected<>snapshot.total_minor then issue='OFFLINE_PAYMENT_MISMATCH';
 else
  begin
   for part in select distinct value->>'product_id' product from jsonb_array_elements(snapshot.order_draft->'items') order by product loop
    perform pg_advisory_xact_lock(hashtextextended(lease.organization_id::text||'recipe:'||part.product,0));
   end loop;
   if private.offline_counter_plan(lease.organization_id,snapshot.order_draft->'items')<>snapshot.recipe_plan
   then raise exception 'OFFLINE_RECIPE_CHANGED'; end if;
   if not lease.snapshot_only then
   for part in
    select (ingredient->>'item_id')::uuid item,sum((ingredient->>'quantity')::numeric) qty
    from jsonb_array_elements(snapshot.recipe_plan) line
    cross join lateral jsonb_array_elements(line->'ingredients') ingredient
    group by 1 order by 1
   loop
    update private.offline_counter_allocations set quantity=quantity-part.qty
    where lease_id=lease.id and item_id=part.item and quantity>=part.qty;
    if not found then raise exception 'OFFLINE_ALLOWANCE_EXCEEDED'; end if;
    update public.stock_balances set reserved_quantity=reserved_quantity-part.qty
    where organization_id=lease.organization_id and branch_id=lease.branch_id and item_id=part.item;
   end loop;
   end if;
   result=public.bareeq_create(snapshot.order_draft||jsonb_build_object('quote_hash',snapshot.quote_hash),
    p_transaction,lease.id::text,p_actor,p_session);
   if result->>'id' is null then raise exception 'OFFLINE_PRICE_CHANGED'; end if;
   -- Existing sales and collections readers use occurrence time. Ledger
   -- movements, cost snapshots and order events retain processing time.
   update public.orders set created_at=p_occurred,completed_at=p_occurred where id=(result->>'id')::uuid;
   update public.payments set verified_at=p_occurred where order_id=(result->>'id')::uuid and status='collected';
   result=jsonb_build_object('status','synchronized','order_id',result->>'id');
  exception when raise_exception then
   -- The subtransaction rolls back the reservation debit and all order writes.
   issue=sqlerrm;
  end;
 end if;
 if issue is not null then
  result=jsonb_build_object('status','requires_attention','issue',issue);
  if lease.snapshot_only then
   insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
   values(lease.organization_id,p_actor,'offline_counter.requires_attention',
     jsonb_build_object('branch_id',lease.branch_id,'lease_id',p_lease,'transaction_id',p_transaction,'issue',issue,'collected_minor',p_collected));
  end if;
 end if;
 insert into private.offline_counter_replays(lease_id,transaction_id,snapshot_id,collected_minor,occurred_at,result) values(p_lease,p_transaction,p_snapshot,p_collected,p_occurred,result);
 return result;
end $$;

commit;
