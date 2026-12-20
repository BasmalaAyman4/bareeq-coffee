begin;

create or replace function public.bareeq_offline_initialize(
 p_org uuid,p_branch uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 lease private.offline_counter_leases;
 product record; draft jsonb; quote jsonb; plan jsonb;
 candidates jsonb:='[]'; candidate jsonb; 
 count_options integer:=0; method text;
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
 and installation_id=p_installation and employee_id=p_user
 order by issued_at desc,id desc limit 1 for update;
 if found then
  lease=private.offline_bound_lease(lease.id,p_installation,p_hash,p_user,p_session);
  if lease.revoked_at is not null then raise exception 'OFFLINE_LEASE_EXPIRED'; end if;
  if lease.expires_at>now() and exists(
   select 1 from private.offline_counter_snapshots s
   where s.lease_id=lease.id and s.order_draft->>'payment_method'='card'
  ) then
   return public.bareeq_offline_workspace(lease.id,p_installation,p_hash,p_user,p_session);
  end if;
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
   foreach method in array array['cash','card'] loop
    draft=jsonb_set(draft,'{payment_method}',to_jsonb(method));
    quote=public.bareeq_quote(draft);
    candidates=candidates||jsonb_build_array(jsonb_build_object('draft',draft,'plan',plan,'quote',quote));
   end loop;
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
create or replace function public.bareeq_resolve_offline_conflict(p_lease uuid,p_transaction uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 l private.offline_counter_leases; r private.offline_counter_replays;
 s private.offline_counter_snapshots; created jsonb; outcome jsonb; product text;
 actor uuid=auth.uid(); staff_session uuid=(auth.jwt()->>'session_id')::uuid;
begin
 select * into l from private.offline_counter_leases where id=p_lease for update;
 if not found or not private.organization_can(l.organization_id,'settings.manage',l.branch_id)
 or public.bareeq_staff(actor,staff_session) is distinct from 'founder' then
  raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 select * into r from private.offline_counter_replays
 where lease_id=l.id and transaction_id=p_transaction for update;
 if not found then raise exception 'OFFLINE_TRANSACTION_NOT_FOUND'; end if;
 if r.result->>'status'='synchronized' then return r.result; end if;
 if not l.snapshot_only or r.result->>'issue' is distinct from 'INSUFFICIENT_STOCK' then
  raise exception 'OFFLINE_CONFLICT_NEEDS_REVIEW';
 end if;
 select * into strict s from private.offline_counter_snapshots where lease_id=l.id and id=r.snapshot_id;
 if r.collected_minor<>s.total_minor or coalesce(s.order_draft->>'payment_method','') not in ('cash','card') then
  raise exception 'OFFLINE_PAYMENT_MISMATCH';
 end if;
 for product in select distinct value->>'product_id' from jsonb_array_elements(s.order_draft->'items') order by 1 loop
  perform pg_advisory_xact_lock(hashtextextended(l.organization_id::text||'recipe:'||product,0));
 end loop;
 if private.offline_counter_plan(l.organization_id,s.order_draft->'items') is distinct from s.recipe_plan then
  raise exception 'OFFLINE_RECIPE_CHANGED';
 end if;
 created=public.bareeq_create(s.order_draft||jsonb_build_object('quote_hash',s.quote_hash),p_transaction,l.id::text,actor,staff_session);
 if created->>'id' is null then raise exception 'OFFLINE_PRICE_CHANGED'; end if;
 update public.orders set created_at=r.occurred_at,completed_at=r.occurred_at where id=(created->>'id')::uuid;
 update public.payments set verified_at=r.occurred_at where order_id=(created->>'id')::uuid and status='collected';
 outcome=jsonb_build_object('status','synchronized','order_id',created->>'id');
 update private.offline_counter_replays set result=outcome where lease_id=l.id and transaction_id=p_transaction;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
 values(l.organization_id,actor,'offline_counter.conflict_resolved',jsonb_build_object(
  'transaction_id',p_transaction,'lease_id',l.id,'branch_id',l.branch_id,'employee_id',l.employee_id,
  'previous_result',r.result,'collected_minor',r.collected_minor,'occurred_at',r.occurred_at,'order_id',created->>'id'));
 return outcome;
end $$;

commit;
