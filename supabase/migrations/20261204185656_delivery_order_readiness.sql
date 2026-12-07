begin;
-- The website remains paused; prepare only the authoritative fee resolver and
-- order lifecycle. A later release must create and reserve orders atomically.
alter table public.orders add column delivery_zone_snapshot jsonb;
create function private.delivery_zone_quote(p_zone uuid,p_branch uuid,p_subtotal bigint) returns jsonb
language plpgsql stable set search_path='' as $$
declare z public.delivery_zones; g public.delivery_governorates;
begin
 if p_subtotal is null or p_subtotal<0 then raise exception 'INVALID_SUBTOTAL'; end if;
 select dz.* into z from public.delivery_zones dz join public.delivery_zone_branches zb on zb.organization_id=dz.organization_id and zb.zone_id=dz.id
 join public.organization_branches ob on ob.organization_id=zb.organization_id and ob.branch_id=zb.branch_id
 join public.branch_profiles bp on bp.organization_id=ob.organization_id and bp.branch_id=ob.branch_id
 join public.branches b on b.id=ob.branch_id
 join public.delivery_governorates dg on dg.organization_id=dz.organization_id and dg.id=dz.governorate_id
 where dz.id=p_zone and zb.branch_id=p_branch and dz.active and dg.active and ob.active and b.active and bp.delivery_enabled;
 if not found then raise exception 'DELIVERY_ZONE_UNAVAILABLE'; end if;
 if p_subtotal<z.minimum_minor then raise exception 'DELIVERY_MINIMUM_NOT_MET'; end if;
 select * into g from public.delivery_governorates where id=z.governorate_id;
 return jsonb_build_object('zone_id',z.id,'zone_name_en',z.name_en,'zone_name_ar',z.name_ar,'governorate_id',g.id,'governorate_name_en',g.name_en,'governorate_name_ar',g.name_ar,'branch_id',p_branch,'fee_minor',z.fee_minor,'minimum_minor',z.minimum_minor,'version',z.version,'currency',(select currency from public.organization_settings where organization_id=z.organization_id));
end $$;
revoke all on function private.delivery_zone_quote(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function private.delivery_zone_quote(uuid,uuid,bigint) to service_role;
-- Keep recipe resolution, consumption and cost accounting in the same engine.
do $$ declare definition text; old_text text; new_text text;
begin
 definition=pg_get_functiondef('private.consume_order_inventory(uuid,uuid)'::regprocedure);
 old_text=$q$if o.payment_method='instapay' and not exists$q$;
 new_text=$q$if o.payment_method='instapay' and o.payment_collection_mode<>'on_delivery' and not exists$q$;
 if strpos(definition,old_text)=0 then raise exception 'Unexpected inventory payment guard'; end if;
 execute replace(definition,old_text,new_text);
end $$;
create function private.staff_on_delivery_order(p_order uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.orders o where o.id=p_order and o.payment_collection_mode='on_delivery' and private.staff_branch_visible(o.branch_id))
$$;
revoke all on function private.staff_on_delivery_order(uuid) from public,anon,authenticated;
grant execute on function private.staff_on_delivery_order(uuid) to authenticated;
alter policy staff_orders on public.orders using (
 private.staff_branch_visible(branch_id) and ((select private.staff_role())='founder' or
 ((select private.staff_role())='cashier' and status in ('new','accepted','preparing','ready','completed','cancelled') and
 (payment_collection_mode='on_delivery' or payment_method in ('cash','card') or exists(select 1 from public.payments p where p.order_id=orders.id and p.status='verified'))))
);
alter policy staff_payments on public.payments using (
 private.staff_order_visible(order_id) and ((select private.staff_role())='founder' or ((select private.staff_role())='cashier' and (method in ('cash','card') or status='verified' or private.staff_on_delivery_order(order_id))))
);
create or replace function public.bareeq_transition(p_id uuid,p_next text,p_user uuid,p_session uuid,p_reason text default '') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o public.orders; r text; old_status text;
begin
 r=public.bareeq_staff(p_user,p_session);
 if r is null or r not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
 select * into o from public.orders where id=p_id for update;
 if not found or not private.order_branch_member(p_user,o.branch_id) then raise exception 'FORBIDDEN'; end if;
 if p_next in ('new','payment_rejected') then raise exception 'PREPAYMENT_RETIRED'; end if;
 if o.source='web' and (o.payment_collection_mode='on_delivery' or p_next='completed') then
  old_status=o.status;
  if old_status=p_next then return to_jsonb(o); end if;
  if not ((old_status='new' and p_next='accepted') or (old_status='accepted' and p_next='preparing') or (old_status='preparing' and p_next='ready') or (old_status='ready' and p_next='completed') or (old_status in ('new','accepted','preparing','ready') and p_next='cancelled')) then raise exception 'INVALID_TRANSITION'; end if;
  if p_next='cancelled' and length(trim(coalesce(p_reason,''))) not between 1 and 500 then raise exception 'REASON_REQUIRED'; end if;
  if p_next='completed' and not exists(select 1 from public.payments where order_id=p_id and status in ('collected','verified') and amount_minor=o.total_minor) then raise exception 'PAYMENT_NOT_COLLECTED'; end if;
  update public.orders set status=p_next,updated_at=now(),completed_at=case when p_next='completed' then now() else completed_at end where id=p_id returning * into o;
  insert into public.order_events(order_id,actor_id,event,previous_state,new_state,reason) values(p_id,p_user,'status_changed',old_status,p_next,nullif(p_reason,''));
  return to_jsonb(o);
 end if;
 return private.bareeq_transition_before_retirement(p_id,p_next,p_user,p_session,p_reason);
end $$;
commit;
