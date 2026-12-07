begin;
-- Historical branch access is independent of whether a branch is currently
-- accepting new business. Session membership is still checked at every read.
create function private.order_branch_member(p_actor uuid,p_branch uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.organization_branches ob
 join public.organization_memberships m on m.organization_id=ob.organization_id
 join public.organizations o on o.id=m.organization_id
 where ob.branch_id=p_branch and m.user_id=p_actor and m.active and not m.must_change_password and o.status='active'
 and (m.all_branches or exists(select 1 from public.membership_branches b where b.organization_id=m.organization_id and b.user_id=m.user_id and b.branch_id=p_branch)))
$$;
revoke all on function private.order_branch_member(uuid,uuid) from public,anon,authenticated;
grant execute on function private.order_branch_member(uuid,uuid) to service_role;
create function private.staff_branch_visible(p_branch uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.organization_branches ob where ob.branch_id=p_branch and private.organization_can(ob.organization_id,'organization.read')) and private.order_branch_member(auth.uid(),p_branch)
$$;
revoke all on function private.staff_branch_visible(uuid) from public,anon,authenticated;
grant execute on function private.staff_branch_visible(uuid) to authenticated;
create function private.staff_order_visible(p_order uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.orders o where o.id=p_order and private.staff_branch_visible(o.branch_id))
$$;
revoke all on function private.staff_order_visible(uuid) from public,anon,authenticated;
grant execute on function private.staff_order_visible(uuid) to authenticated;
alter policy staff_orders on public.orders using (
 private.staff_branch_visible(branch_id) and ((select private.staff_role())='founder' or
 ((select private.staff_role())='cashier' and status in ('new','accepted','preparing','ready','completed','cancelled') and
 (payment_method in ('cash','card') or exists(select 1 from public.payments p where p.order_id=orders.id and p.status='verified'))))
);
alter policy staff_payments on public.payments using (
 private.staff_order_visible(order_id) and ((select private.staff_role())='founder' or ((select private.staff_role())='cashier' and (method in ('cash','card') or status='verified')))
);
alter policy founder_events on public.order_events using ((select private.staff_role())='founder' and private.staff_order_visible(order_id));

-- Disable the legacy intake without removing receipt or payment history.
create or replace function public.bareeq_receipt(p_id uuid,p_token_hash text,p_path text) returns void
language plpgsql security invoker set search_path='' as $$
begin raise exception 'PREPAYMENT_RETIRED'; end $$;
revoke all on function public.bareeq_receipt(uuid,text,text) from public,anon,authenticated;
grant execute on function public.bareeq_receipt(uuid,text,text) to service_role;
alter function public.bareeq_transition(uuid,text,uuid,uuid,text) rename to bareeq_transition_before_retirement;
alter function public.bareeq_transition_before_retirement(uuid,text,uuid,uuid,text) set schema private;
revoke all on function private.bareeq_transition_before_retirement(uuid,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.bareeq_transition_before_retirement(uuid,text,uuid,uuid,text) to service_role;
create function public.bareeq_transition(p_id uuid,p_next text,p_user uuid,p_session uuid,p_reason text default '') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare branch uuid;
begin
 if public.bareeq_staff(p_user,p_session) not in ('founder','cashier') or public.bareeq_staff(p_user,p_session) is null then raise exception 'FORBIDDEN'; end if;
 select branch_id into branch from public.orders where id=p_id;
 if branch is null or not private.order_branch_member(p_user,branch) then raise exception 'FORBIDDEN'; end if;
 if p_next in ('new','payment_rejected') then raise exception 'PREPAYMENT_RETIRED'; end if;
 return private.bareeq_transition_before_retirement(p_id,p_next,p_user,p_session,p_reason);
end $$;
revoke all on function public.bareeq_transition(uuid,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.bareeq_transition(uuid,text,uuid,uuid,text) to service_role;
commit;
