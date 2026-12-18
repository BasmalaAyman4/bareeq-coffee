begin;

-- The Founder must verify the complete local journal before submitting the
-- manifest. A revoked device or an expired lease alone cannot release stock.
create function private.offline_counter_close(
 p_org uuid,p_lease uuid,p_transactions uuid[],p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare lease private.offline_counter_leases; item record; released jsonb:='{}';
begin
 select * into lease from private.offline_counter_leases
 where id=p_lease and organization_id=p_org for update;
 if not found or not private.organization_can(p_org,'settings.manage',lease.branch_id)
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if lease.closed_at is not null then return jsonb_build_object('closed_at',lease.closed_at); end if;
 if lease.expires_at>now() and lease.revoked_at is null then raise exception 'OFFLINE_LEASE_STILL_ACTIVE'; end if;
 if p_transactions is null or array_position(p_transactions,null) is not null
  or length(trim(coalesce(p_reason,''))) not between 1 and 500
 then raise exception 'OFFLINE_CLOSURE_CONFIRMATION_REQUIRED'; end if;

 if exists(select 1 from private.offline_counter_replays r where r.lease_id=p_lease
  and (r.result->>'status' is distinct from 'synchronized' or not (r.transaction_id=any(p_transactions))))
  or exists(select 1 from unnest(p_transactions) as supplied(transaction_id)
   where not exists(select 1 from private.offline_counter_replays r where r.lease_id=p_lease and r.transaction_id=supplied.transaction_id))
 then raise exception 'OFFLINE_REPLAY_NOT_SETTLED'; end if;

 for item in select a.item_id,a.quantity from private.offline_counter_allocations a
  where a.lease_id=p_lease and a.quantity>0 order by a.item_id for update
 loop
  update public.stock_balances b set reserved_quantity=b.reserved_quantity-item.quantity
  where b.organization_id=p_org and b.branch_id=lease.branch_id and b.item_id=item.item_id
   and b.reserved_quantity>=item.quantity;
  if not found then raise exception 'OFFLINE_RESERVATION_MISMATCH'; end if;
  released=jsonb_set(released,array[item.item_id::text],to_jsonb(item.quantity));
 end loop;
 update private.offline_counter_allocations set quantity=0 where lease_id=p_lease and quantity>0;
 update private.offline_counter_leases set closed_at=now() where id=p_lease returning closed_at into lease.closed_at;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
 values(p_org,auth.uid(),'offline_counter.closed',jsonb_build_object('lease_id',p_lease,'reason',trim(p_reason),
  'transactions',p_transactions,'released',released,'closed_at',lease.closed_at));
 return jsonb_build_object('closed_at',lease.closed_at,'released',released);
end $$;
revoke all on function private.offline_counter_close(uuid,uuid,uuid[],text) from public,anon,authenticated,service_role;
commit;
