begin;

-- Device credential is distinct from its public installation identifier.
create table private.offline_counter_device_bindings (
 lease_id uuid primary key references private.offline_counter_leases,
 credential_hash text not null check(credential_hash ~ '^[0-9a-f]{64}$'),
 bound_by uuid not null,
 bound_at timestamptz not null default now()
);
alter table private.offline_counter_device_bindings enable row level security;
revoke all on private.offline_counter_device_bindings from public,anon,authenticated,service_role;

create function public.bareeq_offline_bind(
 p_lease uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns void language plpgsql security definer set search_path='' as $$
declare lease private.offline_counter_leases; existing text;
begin
 select * into lease from private.offline_counter_leases where id=p_lease for update;
 if not found or lease.installation_id is distinct from p_installation
  or public.bareeq_staff(p_user,p_session) is distinct from 'founder'
  or not private.order_branch_member(p_user,lease.branch_id)
  or not exists(select 1 from public.organization_memberships m
   where m.organization_id=lease.organization_id and m.user_id=p_user and m.role='owner' and m.active and not m.must_change_password and (m.all_branches or exists(select 1 from public.membership_branches b where b.organization_id=m.organization_id and b.user_id=m.user_id and b.branch_id=lease.branch_id)))
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if lease.revoked_at is not null or lease.closed_at is not null or lease.expires_at<=now() then
  raise exception 'OFFLINE_LEASE_EXPIRED';
 end if;
 select credential_hash into existing from private.offline_counter_device_bindings where lease_id=p_lease;
 if found then
  if existing is distinct from p_hash then raise exception 'OFFLINE_DEVICE_ALREADY_BOUND'; end if;
  return;
 end if;
 insert into private.offline_counter_device_bindings(lease_id,credential_hash,bound_by) values(p_lease,p_hash,p_user);
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
 values(lease.organization_id,p_user,'offline_counter.device_bound',jsonb_build_object('lease_id',lease.id,'installation_id',p_installation));
end $$;

create function private.offline_bound_lease(
 p_lease uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns private.offline_counter_leases language plpgsql security definer set search_path='' as $$
declare lease private.offline_counter_leases;
begin
 select l.* into lease from private.offline_counter_leases l
 join private.offline_counter_device_bindings d on d.lease_id=l.id
 where l.id=p_lease and l.installation_id=p_installation and d.credential_hash=p_hash and l.employee_id=p_user
 for update of l;
 if not found or public.bareeq_staff(p_user,p_session) is distinct from 'cashier'
  or not private.order_branch_member(p_user,lease.branch_id)
  or not exists(select 1 from public.organization_memberships m
   where m.organization_id=lease.organization_id and m.user_id=p_user and m.role='cashier' and m.active and not m.must_change_password and (m.all_branches or exists(select 1 from public.membership_branches b where b.organization_id=m.organization_id and b.user_id=m.user_id and b.branch_id=lease.branch_id)))
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 return lease;
end $$;
revoke all on function private.offline_bound_lease(uuid,uuid,text,uuid,uuid) from public,anon,authenticated,service_role;

create function public.bareeq_offline_workspace(
 p_lease uuid,p_installation uuid,p_hash text,p_user uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare lease private.offline_counter_leases;
begin
 lease=private.offline_bound_lease(p_lease,p_installation,p_hash,p_user,p_session);
 if lease.revoked_at is not null or lease.closed_at is not null or lease.expires_at<=now() then
  raise exception 'OFFLINE_LEASE_EXPIRED';
 end if;
 return jsonb_build_object(
  'version',1,'leaseId',lease.id,'organizationId',lease.organization_id,'branchId',lease.branch_id,
  'employeeId',lease.employee_id,'installationId',lease.installation_id,
  'issuedAt',floor(extract(epoch from lease.issued_at)*1000),
  'expiresAt',floor(extract(epoch from lease.expires_at)*1000),
  'remaining',coalesce((select jsonb_object_agg(a.item_id,(a.quantity*1000000)::numeric(26,0)::text)
   from private.offline_counter_allocations a where a.lease_id=lease.id),'{}'),
  'options',coalesce((select jsonb_agg(jsonb_build_object(
    'id',s.id,'item',s.order_draft#>'{items,0}','paymentMethod',s.order_draft->>'payment_method',
    'priceMinor',s.total_minor,'recipe',s.recipe_plan->0
   ) order by s.id) from private.offline_counter_snapshots s
   where s.lease_id=lease.id and jsonb_array_length(s.order_draft->'items')=1
    and s.order_draft#>>'{items,0,quantity}'='1'
    and not exists(select 1 from private.offline_counter_carts c where c.lease_id=lease.id and c.snapshot_id=s.id)),'[]')
 );
end $$;
revoke all on function public.bareeq_offline_workspace(uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_offline_workspace(uuid,uuid,text,uuid,uuid) to service_role;

create function public.bareeq_offline_sync(
 p_lease uuid,p_installation uuid,p_hash text,p_transaction uuid,p_selections jsonb,
 p_collected bigint,p_occurred timestamptz,p_user uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.offline_bound_lease(p_lease,p_installation,p_hash,p_user,p_session);
 return private.offline_counter_replay_cart(p_lease,p_transaction,p_selections,p_collected,p_occurred,p_user,p_session);
end $$;
revoke all on function public.bareeq_offline_bind(uuid,uuid,text,uuid,uuid),
 public.bareeq_offline_sync(uuid,uuid,text,uuid,jsonb,bigint,timestamptz,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_offline_bind(uuid,uuid,text,uuid,uuid),
 public.bareeq_offline_sync(uuid,uuid,text,uuid,jsonb,bigint,timestamptz,uuid,uuid) to service_role;
commit;
