begin;
alter table private.offline_counter_leases add column issued_at timestamptz not null default now();

create table private.offline_counter_snapshots (
 lease_id uuid not null references private.offline_counter_leases,
 id uuid not null default gen_random_uuid(),
 order_draft jsonb not null,
 quote_hash text not null,
 total_minor bigint not null,
 recipe_plan jsonb not null,
 primary key (lease_id,id)
);
create table private.offline_counter_replays (
 lease_id uuid not null references private.offline_counter_leases,
 transaction_id uuid not null,
 snapshot_id uuid not null,
 collected_minor bigint not null,
 occurred_at timestamptz not null,
 processed_at timestamptz not null default clock_timestamp(),
 result jsonb not null,
 primary key (lease_id,transaction_id),
 foreign key (lease_id,snapshot_id) references private.offline_counter_snapshots
);
alter table private.offline_counter_snapshots enable row level security;
alter table private.offline_counter_replays enable row level security;
revoke all on private.offline_counter_snapshots,private.offline_counter_replays from public,anon,authenticated,service_role;

create function private.offline_counter_plan(p_org uuid,p_items jsonb)
returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(private.order_line_inventory(
  p_org,line->>'product_id',(line->>'variant_id')::uuid,coalesce(line->'modifier_ids','[]'::jsonb),
  (line->>'quantity')::integer,'counter'
 ) order by position),'[]'::jsonb)
 from jsonb_array_elements(p_items) with ordinality as items(line,position)
$$;

create function private.offline_counter_pin(p_lease uuid,p_items jsonb,p_method text)
returns uuid language plpgsql security definer set search_path='' as $$
declare lease private.offline_counter_leases; draft jsonb; quote jsonb; snapshot uuid;
begin
 select * into lease from private.offline_counter_leases where id=p_lease for update;
 if not found or not private.organization_can(lease.organization_id,'settings.manage',lease.branch_id)
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if lease.revoked_at is not null or lease.closed_at is not null or lease.expires_at<=now()
 then raise exception 'OFFLINE_LEASE_EXPIRED'; end if;
 if p_method is null or p_method not in ('cash','card') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
 draft=jsonb_build_object('branch_id',lease.branch_id,'source','cashier','fulfillment','counter',
  'payment_method',p_method,'items',p_items);
 quote=public.bareeq_quote(draft);
 insert into private.offline_counter_snapshots(lease_id,order_draft,quote_hash,total_minor,recipe_plan)
 values(lease.id,draft,quote->>'quote_hash',(quote->>'total_minor')::bigint,
  private.offline_counter_plan(lease.organization_id,p_items)) returning id into snapshot;
 return snapshot;
end $$;

-- Restricted integration entry point. Enrollment still must authenticate the
-- installation before making replay available to any browser.
create function private.offline_counter_replay(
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
 if issue is not null then result=jsonb_build_object('status','requires_attention','issue',issue); end if;
 insert into private.offline_counter_replays(lease_id,transaction_id,snapshot_id,collected_minor,occurred_at,result) values(p_lease,p_transaction,p_snapshot,p_collected,p_occurred,result);
 return result;
end $$;

alter table private.offline_counter_allocations drop constraint offline_counter_allocations_quantity_check;
alter table private.offline_counter_allocations add check(quantity>=0);
revoke all on function private.offline_counter_plan(uuid,jsonb),private.offline_counter_pin(uuid,jsonb,text),
 private.offline_counter_replay(uuid,uuid,uuid,bigint,timestamptz,uuid,uuid) from public,anon,authenticated,service_role;
commit;
