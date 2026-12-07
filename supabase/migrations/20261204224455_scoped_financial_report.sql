begin;
create or replace function public.bareeq_report(p_day date,p_branch uuid,p_user uuid,p_session uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb; tz text; currency_code text; start_at timestamptz; end_at timestamptz;
begin
 if public.bareeq_staff(p_user,p_session) is distinct from 'founder' or not private.order_branch_member(p_user,p_branch) then raise exception 'FORBIDDEN'; end if;
 if p_day is null then raise exception 'INVALID_DATE'; end if;
 select b.timezone,s.currency into tz,currency_code from public.branches b join public.organization_branches ob on ob.branch_id=b.id join public.organization_settings s on s.organization_id=ob.organization_id where b.id=p_branch;
 if tz is null then raise exception 'INVALID_BRANCH'; end if;
 start_at=p_day::timestamp at time zone tz; end_at=(p_day+1)::timestamp at time zone tz;
 -- One range-limited scan for booked order amounts, separate from collections
 -- which deliberately follow actual payment timestamps rather than sale date.
 with day_orders as (
 select o.*,p.status payment_state,(o.status not in ('cancelled','payment_rejected','awaiting_receipt','awaiting_payment_verification')) booked
 from public.orders o left join public.payments p on p.order_id=o.id
 where o.branch_id=p_branch and o.created_at>=start_at and o.created_at<end_at
 )
 select jsonb_build_object('day',p_day,'timezone',tz,'currency',currency_code,
 'counter_count',count(*) filter(where booked and source='cashier'),
 'web_count',count(*) filter(where booked and source='web'),
 'order_count',count(*),'completed_count',count(*) filter(where status='completed'),
 'cancelled_count',count(*) filter(where status in ('cancelled','payment_rejected')),
 'revenue_minor',coalesce(sum(total_minor) filter(where booked),0),
 'average_minor',coalesce(avg(total_minor) filter(where booked),0),
 'cash_minor',coalesce(sum(total_minor) filter(where booked and payment_method='cash'),0),
 'card_minor',coalesce(sum(total_minor) filter(where booked and payment_method='card'),0),
 'instapay_minor',coalesce(sum(total_minor) filter(where booked and payment_method='instapay'),0),
 'online_minor',coalesce(sum(total_minor) filter(where booked and source='web'),0),
 'dine_in_minor',coalesce(sum(total_minor) filter(where booked and source<>'web' and fulfillment='dine_in'),0),
 'takeaway_minor',coalesce(sum(total_minor) filter(where booked and source<>'web' and fulfillment='takeaway'),0),
 'delivery_minor',coalesce(sum(delivery_minor) filter(where booked),0),
 'uncollected_minor',coalesce(sum(total_minor) filter(where booked and coalesce(payment_state,'unpaid') not in ('collected','verified')),0),
 'uncollected_count',count(*) filter(where booked and coalesce(payment_state,'unpaid') not in ('collected','verified')))
 into result from day_orders;

 select result||jsonb_build_object('collected_minor',coalesce(sum(p.amount_minor),0),
 'collected_cash_minor',coalesce(sum(p.amount_minor) filter(where p.method='cash'),0),
 'collected_card_minor',coalesce(sum(p.amount_minor) filter(where p.method='card'),0),
 'collected_instapay_minor',coalesce(sum(p.amount_minor) filter(where p.method='instapay'),0))
 into result from public.payments p join public.orders o on o.id=p.order_id
 where o.branch_id=p_branch and p.status in ('collected','verified') and p.verified_at>=start_at and p.verified_at<end_at;

 return result || (select jsonb_build_object('inventory_consumption_minor',coalesce(sum(cost_minor),0)::text,'inventory_consumed_orders',count(*)) from public.order_inventory_costs where branch_id=p_branch and consumed_at>=start_at and consumed_at<end_at)
 || jsonb_build_object('top_products',(select coalesce(jsonb_agg(t),'[]') from (
 select i.product_name,sum(i.quantity) quantity,sum(i.line_minor) revenue_minor
 from public.order_items i join public.orders o on o.id=i.order_id
 where o.branch_id=p_branch and o.status not in ('cancelled','payment_rejected','awaiting_receipt','awaiting_payment_verification') and o.created_at>=start_at and o.created_at<end_at
 group by i.product_name order by sum(i.quantity) desc limit 10)t));
end $$;
revoke all on function public.bareeq_report(date,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_report(date,uuid,uuid,uuid) to service_role;
create index if not exists orders_branch_created_at on public.orders(branch_id,created_at);
create function private.report_branch_options() returns jsonb language sql stable security definer set search_path='' as $$
 select case when private.staff_role() is distinct from 'founder' then '[]'::jsonb else coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'active',ob.active and b.active,'timezone',b.timezone) order by (ob.active and b.active) desc,b.name),'[]') end
 from public.branches b join public.organization_branches ob on ob.branch_id=b.id
 where private.staff_branch_visible(b.id)
$$;
revoke all on function private.report_branch_options() from public,anon,authenticated;
grant execute on function private.report_branch_options() to authenticated;
create function public.report_branch_options() returns jsonb language sql stable security invoker set search_path='' as $$select private.report_branch_options()$$;
revoke all on function public.report_branch_options() from public,anon,authenticated;
grant execute on function public.report_branch_options() to authenticated;
commit;
