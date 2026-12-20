begin;

create function public.bareeq_offline_conflicts()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
  'transactionId',r.transaction_id,'leaseId',l.id,'branch',b.name,
  'occurredAt',r.occurred_at,'collectedMinor',r.collected_minor,'paymentMethod',s.order_draft->>'payment_method',
  'issue',r.result->>'issue','items',(select jsonb_agg(jsonb_build_object('id',line->>'product_id','name',p.name,'quantity',line->'quantity')) from jsonb_array_elements(s.order_draft->'items') line left join public.products p on p.id=line->>'product_id'),'ingredients',ingredients.details
 ) order by r.occurred_at desc,r.transaction_id),'[]')
 from private.offline_counter_replays r
 join private.offline_counter_leases l on l.id=r.lease_id
 join private.offline_counter_snapshots s on s.lease_id=l.id and s.id=r.snapshot_id
 join public.branches b on b.id=l.branch_id
 cross join lateral (
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',required.item_id,'name',i.name,'nameAr',i.name_ar,'unit',i.base_unit,'required',required.quantity,
   'available',greatest(0,coalesce(sb.quantity-sb.reserved_quantity,0)),
   'shortage',greatest(0,required.quantity-greatest(0,coalesce(sb.quantity-sb.reserved_quantity,0)))
  ) order by required.item_id),'[]') details
  from (
   select (ingredient->>'item_id')::uuid item_id,sum((ingredient->>'quantity')::numeric) quantity
   from jsonb_array_elements(s.recipe_plan) line
   cross join lateral jsonb_array_elements(line->'ingredients') ingredient group by 1
  ) required
  left join public.inventory_items i on i.id=required.item_id and i.organization_id=l.organization_id
  left join public.stock_balances sb on sb.organization_id=l.organization_id and sb.branch_id=l.branch_id and sb.item_id=required.item_id
 ) ingredients
 where public.bareeq_staff(auth.uid(),(auth.jwt()->>'session_id')::uuid)='founder'
 and r.result->>'status'='requires_attention'
 and private.organization_can(l.organization_id,'settings.manage',l.branch_id)
$$;

create function public.bareeq_resolve_offline_conflict(p_lease uuid,p_transaction uuid)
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
 if r.collected_minor<>s.total_minor or s.order_draft->>'payment_method' is distinct from 'cash' then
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

revoke all on function public.bareeq_offline_conflicts(), public.bareeq_resolve_offline_conflict(uuid,uuid) from public,anon;
grant execute on function public.bareeq_offline_conflicts(), public.bareeq_resolve_offline_conflict(uuid,uuid) to authenticated;

commit;

