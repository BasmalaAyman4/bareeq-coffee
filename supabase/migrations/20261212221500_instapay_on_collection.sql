begin;

-- Expose eligibility only. Suspended banking details stay private.
create function public.bareeq_checkout_methods(p_branch uuid, p_fulfillment text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((
  select jsonb_build_object('cash', true, 'instapay', exists(
   select 1 from private.suspended_checkout_payment_details d
   where d.branch_id=b.id and nullif(trim(d.instapay_details),'') is not null
  ))
  from public.branches b
  join public.organization_branches ob on ob.branch_id=b.id and ob.active
  join public.organizations o on o.id=ob.organization_id and o.status='active'
  join public.branch_profiles bp on bp.branch_id=b.id and bp.organization_id=ob.organization_id
  where b.id=p_branch and b.active and case p_fulfillment
   when 'takeaway' then bp.pickup_enabled
   when 'dine_in' then bp.dine_in_enabled
   -- This checkout still uses legacy fixed pricing. Do not bypass configured zones.
   when 'delivery' then bp.delivery_enabled and not exists(
    select 1 from public.delivery_zone_branches dzb
    where dzb.organization_id=ob.organization_id and dzb.branch_id=b.id
   )
   else false end
 ), '{"cash":false,"instapay":false}'::jsonb)
$$;
revoke all on function public.bareeq_checkout_methods(uuid,text) from public,anon,authenticated;
grant execute on function public.bareeq_checkout_methods(uuid,text) to service_role;

create or replace function public.bareeq_quote(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare methods jsonb;
begin
 if p->>'source'='cashier' then return private.bareeq_quote_before_checkout_pause(p); end if;
 if p->>'source' is distinct from 'web' then raise exception 'INVALID_ORDER'; end if;
 methods=public.bareeq_checkout_methods((p->>'branch_id')::uuid,p->>'fulfillment');
 if not (methods->>'cash')::boolean then raise exception 'ONLINE_CHECKOUT_PAUSED'; end if;
 if coalesce((methods->>(p->>'payment_method'))::boolean,false) is not true then
  raise exception 'PAYMENT_METHOD_UNAVAILABLE';
 end if;
 return private.bareeq_quote_before_checkout_pause(p)-'instapay_details';
end $$;

-- Apply the collection workflow to the existing atomic order writer. Its
-- stock-plan trigger checks recipes and available balances on creation and
-- again before preparation; the counter branch is unchanged.
do $migration$
declare definition text; change record;
begin
 definition=pg_get_functiondef('public.bareeq_create(jsonb,uuid,text,uuid,uuid)'::regprocedure);
 for change in select * from (values
  ($old$ if p->>'payment_method'='instapay' and nullif(q->>'instapay_details','') is null then raise exception 'INSTAPAY_NOT_CONFIGURED'; end if;$old$, ''),
  ($old$ when p->>'payment_method'='instapay' then 'awaiting_receipt'$old$, ''),
  ($old$status,payment_method,total_minor,delivery_minor$old$, $new$status,payment_method,payment_collection_mode,total_minor,delivery_minor$new$),
  ($old$initial,p->>'payment_method',(q->>'total_minor')$old$, $new$initial,p->>'payment_method',case when p->>'source'='web' then 'on_delivery' else 'legacy' end,(q->>'total_minor')$new$),
  ($old$ insert into public.payments(order_id$old$, $new$ if o.payment_method<>'instapay' then
 insert into public.payments(order_id$new$),
  ($old$ insert into private.order_keys$old$, $new$ end if;
 insert into private.order_keys$new$)
 ) edits(before_text,after_text) loop
  if strpos(definition,change.before_text)=0 then raise exception 'Unexpected checkout definition'; end if;
  definition=replace(definition,change.before_text,change.after_text);
 end loop;
 execute definition;
end $migration$;

create or replace function public.bareeq_collect_payment(p_id uuid,p_reference text,p_user uuid,p_session uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o public.orders; payment public.payments; r text; reference text;
begin
 r=public.bareeq_staff(p_user,p_session);
 if r is null or r not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
 select * into o from public.orders where id=p_id for update;
 if not found or not private.order_branch_member(p_user,o.branch_id) then raise exception 'FORBIDDEN'; end if;
 if o.source<>'web' or o.payment_collection_mode<>'on_delivery'
  or o.status not in ('ready','completed') or o.payment_method not in ('cash','instapay') then
  raise exception 'INVALID_COLLECTION_STATE';
 end if;
 if length(coalesce(p_reference,''))>120 then raise exception 'INVALID_REFERENCE'; end if;
 reference=nullif(trim(p_reference),'');
 select * into payment from public.payments where order_id=p_id for update;
 if not found then
  if o.payment_method<>'instapay' then raise exception 'INVALID_PAYMENT_STATE'; end if;
  insert into public.payments(order_id,method,status,amount_minor,verified_by,verified_at,collection_reference)
  values(o.id,o.payment_method,'collected',o.total_minor,p_user,now(),reference) returning * into payment;
 else
  if payment.method<>o.payment_method or payment.amount_minor<>o.total_minor then raise exception 'INVALID_PAYMENT_STATE'; end if;
  if payment.status='collected' then return to_jsonb(payment); end if;
  if payment.status<>'unpaid' then raise exception 'INVALID_PAYMENT_STATE'; end if;
  update public.payments set status='collected',verified_by=p_user,verified_at=now(),collection_reference=reference
  where order_id=p_id returning * into payment;
 end if;
 insert into public.order_events(order_id,actor_id,event,previous_state,new_state,reason)
 values(p_id,p_user,'payment_collected','unpaid','collected',payment.collection_reference);
 return to_jsonb(payment);
end $$;
commit;
