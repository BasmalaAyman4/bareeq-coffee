begin;
alter table public.orders add column payment_collection_mode text not null default 'legacy' check(payment_collection_mode in ('legacy','on_delivery'));
update public.orders set payment_collection_mode='on_delivery' where source='web' and payment_method='cash';
alter table public.payments add column collection_reference text check(length(collection_reference)<=120);
create function public.bareeq_collect_payment(p_id uuid,p_reference text,p_user uuid,p_session uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o public.orders; payment public.payments; r text;
begin
 r=public.bareeq_staff(p_user,p_session);
 if r is null or r not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
 select * into o from public.orders where id=p_id for update;
 if not found or not private.order_branch_member(p_user,o.branch_id) then raise exception 'FORBIDDEN'; end if;
 if o.source<>'web' or o.payment_collection_mode<>'on_delivery' or o.status not in ('ready','completed') or o.payment_method not in ('cash','instapay') then raise exception 'INVALID_COLLECTION_STATE'; end if;
 if length(coalesce(p_reference,''))>120 then raise exception 'INVALID_REFERENCE'; end if;
 select * into payment from public.payments where order_id=p_id for update;
 if not found or payment.method<>o.payment_method or payment.amount_minor<>o.total_minor then raise exception 'INVALID_PAYMENT_STATE'; end if;
 if payment.status='collected' then return to_jsonb(payment); end if;
 if payment.status<>'unpaid' then raise exception 'INVALID_PAYMENT_STATE'; end if;
 update public.payments set status='collected',verified_by=p_user,verified_at=now(),collection_reference=nullif(trim(p_reference),'') where order_id=p_id returning * into payment;
 insert into public.order_events(order_id,actor_id,event,previous_state,new_state,reason) values(p_id,p_user,'payment_collected','unpaid','collected',payment.collection_reference);
 return to_jsonb(payment);
end $$;
revoke all on function public.bareeq_collect_payment(uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_collect_payment(uuid,text,uuid,uuid) to service_role;
create or replace function public.bareeq_transition(p_id uuid,p_next text,p_user uuid,p_session uuid,p_reason text default '') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o public.orders; r text;
begin
 r=public.bareeq_staff(p_user,p_session);
 if r is null or r not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
 select * into o from public.orders where id=p_id for update;
 if not found or not private.order_branch_member(p_user,o.branch_id) then raise exception 'FORBIDDEN'; end if;
 if p_next in ('new','payment_rejected') then raise exception 'PREPAYMENT_RETIRED'; end if;
 if o.source='web' and p_next='completed' then
  if o.status='completed' then return to_jsonb(o); end if;
  if o.status<>'ready' then raise exception 'INVALID_TRANSITION'; end if;
  if not exists(select 1 from public.payments where order_id=p_id and status in ('collected','verified') and amount_minor=o.total_minor) then raise exception 'PAYMENT_NOT_COLLECTED'; end if;
  update public.orders set status='completed',updated_at=now(),completed_at=now() where id=p_id returning * into o;
  insert into public.order_events(order_id,actor_id,event,previous_state,new_state) values(p_id,p_user,'status_changed','ready','completed');
  return to_jsonb(o);
 end if;
 return private.bareeq_transition_before_retirement(p_id,p_next,p_user,p_session,p_reason);
end $$;
commit;
