begin;

alter table public.branch_profiles add column instapay_on_collection boolean not null default false;
update public.branch_profiles p set instapay_on_collection=true
where exists (select 1 from private.suspended_checkout_payment_details d
              where d.branch_id=p.branch_id and nullif(trim(d.instapay_details),'') is not null);

do $migration$
declare definition text; before_text text := 'version=b.version+1 where organization_id=p_org and branch_id=target';
begin
 definition=pg_get_functiondef('private.operations_save(uuid,text,jsonb)'::regprocedure);
 if strpos(definition,before_text)=0 then raise exception 'Unexpected branch settings definition'; end if;
 execute replace(definition,before_text,
  'instapay_on_collection=coalesce((p->>''instapay_on_collection'')::boolean,b.instapay_on_collection),'||before_text);
end $migration$;

create or replace function public.bareeq_checkout_methods(p_branch uuid,p_fulfillment text)
returns jsonb language sql stable security definer set search_path='' as $$
 with eligible as (
  select bp.organization_id,bp.branch_id,bp.instapay_on_collection
  from public.branch_profiles bp
  join public.branches b on b.id=bp.branch_id and b.active
  join public.organization_branches ob using (organization_id,branch_id)
  join public.organizations o on o.id=bp.organization_id and o.status='active'
  where bp.branch_id=p_branch and ob.active and case p_fulfillment
   when 'takeaway' then bp.pickup_enabled when 'dine_in' then bp.dine_in_enabled
   when 'delivery' then bp.delivery_enabled else false end
 ), options as (
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',z.id,'name_en',z.name_en,'name_ar',z.name_ar,'governorate_id',g.id,
   'governorate_en',g.name_en,'governorate_ar',g.name_ar,
   'fee_minor',z.fee_minor,'minimum_minor',z.minimum_minor
  ) order by g.name_en,z.name_en),'[]'::jsonb) zones
  from eligible e
  join public.delivery_zone_branches zb using (organization_id,branch_id)
  join public.delivery_zones z on z.organization_id=e.organization_id and z.id=zb.zone_id and z.active
  join public.delivery_governorates g on g.organization_id=e.organization_id and g.id=z.governorate_id and g.active
  where p_fulfillment='delivery'
 )
 select coalesce((
  select jsonb_build_object('cash',true,'instapay',e.instapay_on_collection,'zones',a.zones)
  from eligible e cross join options a where p_fulfillment<>'delivery' or jsonb_array_length(a.zones)>0
 ), '{"cash":false,"instapay":false,"zones":[]}'::jsonb)
$$;
revoke all on function public.bareeq_checkout_methods(uuid,text) from public,anon,authenticated;
grant execute on function public.bareeq_checkout_methods(uuid,text) to service_role;
-- The existing zone resolver runs as the Edge Function's database role.
grant select on public.branch_profiles,public.delivery_zone_branches,
 public.delivery_zones,public.delivery_governorates to service_role;

create or replace function public.bareeq_quote(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare methods jsonb; q jsonb; zone jsonb; subtotal bigint; fee integer;
begin
 if p->>'source'='cashier' then return private.bareeq_quote_before_checkout_pause(p); end if;
 if p->>'source' is distinct from 'web' then raise exception 'INVALID_ORDER'; end if;
 methods=public.bareeq_checkout_methods((p->>'branch_id')::uuid,p->>'fulfillment');
 if not (methods->>'cash')::boolean then raise exception 'ONLINE_CHECKOUT_PAUSED'; end if;
 if p->>'payment_method' is null or p->>'payment_method' not in ('cash','instapay')
 or not (methods->>(p->>'payment_method'))::boolean then raise exception 'PAYMENT_METHOD_UNAVAILABLE'; end if;
 if p->>'fulfillment'<>'delivery' then
  return private.bareeq_quote_before_checkout_pause(p)-'instapay_details';
 end if;
 if p->>'delivery_zone_id' is null then raise exception 'DELIVERY_ZONE_REQUIRED'; end if;
 if jsonb_typeof(p->'address') is distinct from 'string' or length(trim(p->>'address')) not between 5 and 300 then raise exception 'INVALID_ADDRESS'; end if;
 -- Reuse the existing item/variant pricing without its legacy flat delivery fee.
 q=private.bareeq_quote_before_checkout_pause(p||'{"fulfillment":"takeaway"}')-'instapay_details';
 subtotal=(q->>'total_minor')::bigint;
 zone=private.delivery_zone_quote((p->>'delivery_zone_id')::uuid,(p->>'branch_id')::uuid,subtotal);
 fee=(zone->>'fee_minor')::integer;
 return q||jsonb_build_object('items_minor',subtotal,'delivery_minor',fee,'total_minor',subtotal+fee,
  'currency',zone->>'currency','delivery_zone_snapshot',zone,
  'quote_hash',md5((q->>'quote_hash')||':'||zone::text));
end $$;

alter table public.orders drop constraint orders_delivery_check;
alter table public.orders add constraint orders_delivery_check check (
 (fulfillment='delivery' and source='web' and delivery_minor>=0 and delivery_address is not null
  and length(trim(delivery_address)) between 5 and 300 and total_minor>=delivery_minor
  and case when delivery_zone_snapshot is null then delivery_minor=3000
    else (delivery_zone_snapshot->>'fee_minor')::bigint is not distinct from delivery_minor::bigint end)
 or (fulfillment<>'delivery' and delivery_minor=0 and delivery_address is null and delivery_zone_snapshot is null)
);

do $migration$
declare definition text; change record;
begin
 definition=pg_get_functiondef('public.bareeq_create(jsonb,uuid,text,uuid,uuid)'::regprocedure);
 for change in select * from (values
  ('delivery_minor,delivery_address,created_by','delivery_minor,delivery_address,delivery_zone_snapshot,currency,created_by'),
  ($old$then trim(p->>'address') else null end,p_user$old$,
   $new$then trim(p->>'address') else null end,q->'delivery_zone_snapshot',q->>'currency',p_user$new$)
 ) edits(before_text,after_text) loop
  if strpos(definition,change.before_text)=0 then raise exception 'Unexpected checkout definition'; end if;
  definition=replace(definition,change.before_text,change.after_text);
 end loop;
 execute definition;
end $migration$;
commit;
