begin;
alter table public.stock_counts add column count_mode text not null default 'full' check(count_mode in ('full','partial')),
 add column scheduled_month date check(scheduled_month is null or extract(day from scheduled_month)=1);
create unique index stock_counts_monthly_once on public.stock_counts(organization_id,branch_id,scheduled_month) where scheduled_month is not null;
alter table public.organization_settings add column stock_count_schedule_start date not null default ((date_trunc('month',current_date)+interval '1 month')::date);
-- Change only creation; the locked measurement, approval and movement logic
-- remains exactly the existing implementation.
do $$ declare definition text; old_text text; new_text text;
begin
 definition=pg_get_functiondef('private.management_command(uuid,text,uuid,jsonb)'::regprocedure);
 old_text=$q$perform private.inventory_keys(p,array['branch_id','notes']);
 insert into public.stock_counts(organization_id,branch_id,notes,created_by) values(p_org,branch,coalesce(p->>'notes',''),auth.uid()) returning id into row_id;
 insert into public.stock_count_lines(organization_id,count_id,item_id) select p_org,row_id,id from public.inventory_items where organization_id=p_org and active;$q$;
 new_text=$q$perform private.inventory_keys(p,array['branch_id','notes','mode','item_ids']);
 if coalesce(p->>'mode','full') not in ('full','partial') then raise exception 'INVALID_COUNT_MODE'; end if;
 if coalesce(p->>'mode','full')='partial' then
  if jsonb_typeof(p->'item_ids') is distinct from 'array' or jsonb_array_length(p->'item_ids') not between 1 and 10000 then raise exception 'INVALID_COUNT_ITEMS'; end if;
  if (select count(*) from public.inventory_items where organization_id=p_org and active and id in (select value::uuid from jsonb_array_elements_text(p->'item_ids')))<>jsonb_array_length(p->'item_ids') then raise exception 'INVALID_COUNT_ITEMS'; end if;
 elsif p ? 'item_ids' then raise exception 'INVALID_COUNT_ITEMS'; end if;
 insert into public.stock_counts(organization_id,branch_id,notes,created_by,count_mode) values(p_org,branch,coalesce(p->>'notes',''),auth.uid(),coalesce(p->>'mode','full')) returning id into row_id;
 insert into public.stock_count_lines(organization_id,count_id,item_id) select p_org,row_id,id from public.inventory_items where organization_id=p_org and active and (coalesce(p->>'mode','full')='full' or id in (select value::uuid from jsonb_array_elements_text(p->'item_ids')));$q$;
 if strpos(definition,old_text)=0 then raise exception 'Unexpected stock count creation implementation'; end if;
 execute replace(definition,old_text,new_text);
end $$;

-- Capture the locked balance at the moment of every NEW ledger entry.
-- No historical movement is rewritten or retrospectively estimated.
alter table public.stock_movements add column balance_before numeric(20,6),add column balance_after numeric(20,6),
 add constraint stock_movement_balance_pair check((balance_before is null and balance_after is null) or (balance_before is not null and balance_after is not null and balance_after=balance_before+quantity_change));
create function private.capture_movement_balance() returns trigger language plpgsql set search_path='' as $$
begin
 select quantity into new.balance_before from public.stock_balances where organization_id=new.organization_id and branch_id=new.branch_id and item_id=new.item_id;
 if new.balance_before is not null then new.balance_after=new.balance_before+new.quantity_change; end if;
 return new;
end $$;
revoke all on function private.capture_movement_balance() from public,anon,authenticated;
create trigger capture_movement_balance before insert on public.stock_movements for each row execute function private.capture_movement_balance();
-- Existing inventory queries retain their shape, with an authoritative opening flag.
do $$ declare definition text; old_text text='end unit_cost_minor'; begin
 definition=pg_get_functiondef('private.inventory_read_base(uuid,uuid,text,integer,text,uuid,text)'::regprocedure);
 if strpos(definition,old_text)=0 then raise exception 'Unexpected inventory item query'; end if;
 execute replace(definition,old_text,old_text||', exists(select 1 from public.stock_movements m where m.organization_id=p_org and m.branch_id=p_branch and m.item_id=i.id) has_inventory_history');
end $$;

-- Scheduled monthly sessions are created once per branch/month, starting
-- next month, by a service-only job. No stock is adjusted automatically.
create function private.create_monthly_stock_counts(p_now timestamptz default now()) returns integer
language plpgsql set search_path='' as $$
declare r record; count_id uuid; created integer=0;
begin
 for r in
 select ob.organization_id,ob.branch_id,date_trunc('month',p_now at time zone s.timezone)::date as scheduled_month,owner.user_id
 from public.organization_branches ob join public.branches b on b.id=ob.branch_id join public.organization_settings s on s.organization_id=ob.organization_id
 join public.organizations o on o.id=ob.organization_id
 join lateral(select m.user_id from public.organization_memberships m where m.organization_id=ob.organization_id and m.role='owner' and m.active and not m.must_change_password order by m.user_id limit 1) owner on true
 where ob.active and b.active and o.status='active' and s.count_frequency='monthly'
 and date_trunc('month',p_now at time zone s.timezone)::date>=s.stock_count_schedule_start
 and exists(select 1 from public.feature_entitlements e where e.organization_id=ob.organization_id and e.feature='stock_counts' and e.enabled and (e.valid_until is null or e.valid_until>p_now))
 and exists(select 1 from public.inventory_items i where i.organization_id=ob.organization_id and i.active)
 loop
  count_id=null;
  insert into public.stock_counts(organization_id,branch_id,created_by,notes,scheduled_month) values(r.organization_id,r.branch_id,r.user_id,'Monthly scheduled stock count',r.scheduled_month) on conflict do nothing returning id into count_id;
  if count_id is not null then
   insert into public.stock_count_lines(organization_id,count_id,item_id) select r.organization_id,count_id,id from public.inventory_items where organization_id=r.organization_id and active;
   created=created+1;
  end if;
 end loop;
 return created;
end $$;
revoke all on function private.create_monthly_stock_counts(timestamptz) from public,anon,authenticated;
-- Cron is present on hosted Supabase; isolated PostgreSQL tests can invoke the
-- same service routine deterministically without installing an extension.
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  execute $job$select cron.schedule('bareeq-monthly-stock-counts','15 * * * *','select private.create_monthly_stock_counts()')$job$;
 end if;
end $$;

alter function private.management_read(uuid,uuid,text,integer,text,uuid,text) rename to management_read_before_count_ux;
create function private.management_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; summary jsonb; rows jsonb; doc public.stock_counts; total bigint; counted bigint; shortage numeric; surplus numeric; missing_cost bigint; next_date date; scheduled_pending bigint;
begin
 result=private.management_read_before_count_ux(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter);
 if p_view='counts' then
  select case when s.count_frequency='monthly' then greatest(s.stock_count_schedule_start,(date_trunc('month',now() at time zone s.timezone)+interval '1 month')::date) end into next_date from public.organization_settings s where organization_id=p_org;
  select count(*) into scheduled_pending from public.stock_counts where organization_id=p_org and branch_id=p_branch and scheduled_month is not null and status in ('draft','in_progress','pending');
  return jsonb_set(result,'{summary}',(result->'summary')||jsonb_build_object('next_scheduled_date',next_date,'scheduled_pending',scheduled_pending));
 end if;
 if p_view<>'count' then return result; end if;
 select * into doc from public.stock_counts where id=p_id and organization_id=p_org and branch_id=p_branch;
 select count(*),count(*) filter(where l.actual is not null and l.measured_at is not null),
 coalesce(sum(abs(case when doc.status='approved' then m.value_change_minor else (l.actual-l.expected)*l.unit_cost_minor end)) filter(where l.actual<l.expected),0),
 coalesce(sum(case when doc.status='approved' then m.value_change_minor else (l.actual-l.expected)*l.unit_cost_minor end) filter(where l.actual>l.expected),0),
 count(*) filter(where l.actual<>l.expected and (case when doc.status='approved' then m.value_change_minor else l.unit_cost_minor end) is null)
 into total,counted,shortage,surplus,missing_cost from public.stock_count_lines l
 left join public.stock_movements m on doc.status='approved' and m.organization_id=p_org and m.branch_id=p_branch and m.reference_id=p_id and m.item_id=l.item_id and m.kind='adjustment'
 where l.count_id=p_id and l.organization_id=p_org;
 select coalesce(jsonb_agg(j.value||jsonb_build_object('name_ar',i.name_ar,'variance_minor',case when doc.status='approved' then (case when (j.value->>'actual')::numeric=(j.value->>'expected')::numeric then '0' else m.value_change_minor::text end) else j.value->>'variance_minor' end) order by j.ordinality),'[]') into rows
 from jsonb_array_elements(result->'rows') with ordinality j(value,ordinality) join public.inventory_items i on i.id=(j.value->>'item_id')::uuid and i.organization_id=p_org
 left join public.stock_movements m on doc.status='approved' and m.organization_id=p_org and m.branch_id=p_branch and m.reference_id=p_id and m.item_id=i.id and m.kind='adjustment';
 summary=result->'summary'||jsonb_build_object('item_count',total,'counted_count',counted,'shortage_minor',shortage::text,'surplus_minor',surplus::text,'net_variance_minor',(surplus-shortage)::text,'missing_cost_count',missing_cost);
 return jsonb_set(jsonb_set(result,'{summary}',summary),'{rows}',rows);
end $$;
revoke all on function private.management_read(uuid,uuid,text,integer,text,uuid,text) from public,anon,authenticated;
grant execute on function private.management_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
revoke all on function private.management_read_before_count_ux(uuid,uuid,text,integer,text,uuid,text) from public,anon,authenticated;
create or replace function public.management_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb language sql stable security invoker set search_path='' as $$select private.management_read(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter)$$;

-- Date ranges are evaluated in the organization timezone. Paginated export uses
-- the same scoped filter; the browser never reads ledger tables directly.
create function private.stock_movements_read(p_org uuid,p_branch uuid,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '',p_from date default null,p_to date default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; tz text;
begin
 if p_branch is null or not private.inventory_enabled(p_org) or not private.organization_can(p_org,'inventory.read',p_branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_page is null or p_page not between 1 and 1000000 or p_search is null or length(p_search)>120 or p_filter is null or p_filter not in ('','opening','purchase_receipt','purchase_return','waste','adjustment','order_consumption') or (p_from is not null and p_to is not null and p_from>p_to) then raise exception 'INVALID_FILTER'; end if;
 select timezone into tz from public.organization_settings where organization_id=p_org;
 with matched as materialized (
 select m.*,i.name,i.name_ar,i.sku,i.base_unit,b.name branch_name,o.number order_number,
 po.id purchase_id,po.number purchase_number,c.id count_id,
 case when c.id is not null then 'SC-'||upper(left(c.id::text,6)) when o.id is not null then '#'||o.number::text when po.id is not null then 'PO-'||po.number::text end reference_label,
 coalesce(nullif(em.full_name,''),sr.user_code) actor_name
 from public.stock_movements m join public.inventory_items i on i.organization_id=p_org and i.id=m.item_id join public.branches b on b.id=m.branch_id
 left join public.orders o on o.id=m.order_id and o.branch_id=m.branch_id
 left join public.stock_counts c on m.kind='adjustment' and c.organization_id=p_org and c.branch_id=m.branch_id and c.id=m.reference_id
 left join public.purchase_receipts pr on m.kind='purchase_receipt' and pr.organization_id=p_org and pr.id=m.reference_id
 left join public.purchase_returns ret on m.kind='purchase_return' and ret.organization_id=p_org and ret.id=m.reference_id
 left join public.purchase_receipt_items pri on pri.organization_id=p_org and pri.id=ret.receipt_item_id
 left join public.purchases po on po.organization_id=p_org and po.branch_id=m.branch_id and po.id=coalesce(pr.purchase_id,pri.purchase_id)
 left join public.organization_memberships em on em.organization_id=p_org and em.user_id=m.actor_id
 left join public.staff_roles sr on sr.user_id=m.actor_id and em.user_id is not null
 where m.organization_id=p_org and m.branch_id=p_branch and (p_id is null or m.item_id=p_id) and (p_filter='' or m.kind=p_filter)
 and (p_from is null or m.created_at>=p_from::timestamp at time zone tz) and (p_to is null or m.created_at<(p_to+1)::timestamp at time zone tz)
 ), filtered as materialized (select * from matched where concat_ws(' ',name,name_ar,sku,reason,reference_label,order_id::text) ilike '%'||p_search||'%')
 select jsonb_build_object('rows',(select coalesce(jsonb_agg(to_jsonb(t) order by created_at desc,id),'[]') from(select * from filtered order by created_at desc,id limit 20 offset (p_page-1)*20)t),'total',count(*),'page',p_page,'page_size',20,'net_value_minor',coalesce(sum(value_change_minor),0)::text) into result from filtered;
 return result;
end $$;
revoke all on function private.stock_movements_read(uuid,uuid,integer,text,uuid,text,date,date) from public,anon,authenticated;
grant execute on function private.stock_movements_read(uuid,uuid,integer,text,uuid,text,date,date) to authenticated;
create function public.stock_movements_read(p_org uuid,p_branch uuid,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '',p_from date default null,p_to date default null,p_view text default 'movements') returns jsonb language sql stable security invoker set search_path='' as $$select private.stock_movements_read(p_org,p_branch,p_page,p_search,p_id,p_filter,p_from,p_to)$$;
revoke all on function public.stock_movements_read(uuid,uuid,integer,text,uuid,text,date,date,text) from public,anon,authenticated;
grant execute on function public.stock_movements_read(uuid,uuid,integer,text,uuid,text,date,date,text) to authenticated;
commit;
