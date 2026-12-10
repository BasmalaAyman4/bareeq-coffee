begin;

create function private.record_purchase(p_org uuid,p_action text,p_key uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  branch uuid := (p->>'branch_id')::uuid;
  supplier uuid := (p->>'vendor_id')::uuid;
  items jsonb := p->'items';
  previous private.inventory_requests;
  purchase jsonb;
  receipt jsonb;
  line jsonb;
begin
  if auth.uid() is null or branch is null or not private.inventory_enabled(p_org,'procurement')
    or not private.organization_can(p_org,'purchases.receive',branch) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_key is null or p_action is distinct from 'purchase.record' then raise exception 'INVALID_REQUEST'; end if;
  perform private.inventory_keys(p,array['branch_id','vendor_id','purchase_date','reference','notes','items']);
  if coalesce(p->>'purchase_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'INVALID_DATE'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100 then raise exception 'INVALID_ITEMS'; end if;
  if (select count(distinct (value->>'item_id')::uuid) from jsonb_array_elements(items)) <> jsonb_array_length(items) then
    raise exception 'INVALID_ITEMS';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
  select * into previous from private.inventory_requests where organization_id=p_org and key=p_key;
  if found then
    if previous.action<>p_action or previous.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return previous.response;
  end if;

  perform 1 from public.vendors where organization_id=p_org and id=supplier and active for share;
  if not found then raise exception 'NOT_FOUND'; end if;
  -- Take the receiving locks up front in item order. Supplier package edits
  -- take the same item locks before changing the conversion or deactivating it.
  for line in select value from jsonb_array_elements(items) order by (value->>'item_id')::uuid loop
    perform private.inventory_keys(line,array['item_id','quantity','unit_cost_minor','package_version']);
    perform 1 from public.inventory_items where organization_id=p_org and id=(line->>'item_id')::uuid and active for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    perform 1 from public.vendor_items where organization_id=p_org and vendor_id=supplier
      and item_id=(line->>'item_id')::uuid and enabled and version=(line->>'package_version')::bigint;
    if not found then raise exception 'VERSION_CONFLICT'; end if;
  end loop;

  purchase := private.inventory_command(p_org,'purchase.create',gen_random_uuid(),(p-'items')||jsonb_build_object(
    'items',(select jsonb_agg(value-'package_version') from jsonb_array_elements(items))));
  perform private.inventory_command(p_org,'purchase.order',gen_random_uuid(),jsonb_build_object('id',purchase->'id'));
  receipt := private.inventory_command(p_org,'purchase.receive',gen_random_uuid(),jsonb_build_object(
    'id',purchase->'id','items',(select jsonb_agg(jsonb_build_object('item_id',value->'item_id','quantity',value->'quantity')) from jsonb_array_elements(items))));
  purchase := jsonb_build_object('id',purchase->'id','receipt_id',receipt->'id','status','received');
  insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,p_action,p,purchase);
  return purchase;
end $$;
revoke all on function private.record_purchase(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.record_purchase(uuid,text,uuid,jsonb) to authenticated;
create function public.record_purchase(p_org uuid,p_action text,p_key uuid,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$select private.record_purchase(p_org,p_action,p_key,p)$$;
revoke all on function public.record_purchase(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.record_purchase(uuid,text,uuid,jsonb) to authenticated;

do $$
declare original text; definition text;
begin
  original := pg_get_functiondef('private.inventory_read_base(uuid,uuid,text,integer,text,uuid,text)'::regprocedure);
  definition := replace(original, 'p.branch_id=p_branch and (p.number::text',
    'p.branch_id=p_branch and (p_filter in ('''',''all'') or p.status=p_filter or (p_filter=''pending'' and p.status in (''draft'',''ordered'',''partially_received''))) and (p.number::text');
  if definition=original then raise exception 'PURCHASE_LIST_CHANGED'; end if;
  original := definition;
  definition := replace(definition, $old$return to_jsonb(doc)||jsonb_build_object('items',$old$, $new$return to_jsonb(doc)||jsonb_build_object(
    'vendor_name',(select name from public.vendors where organization_id=p_org and id=doc.vendor_id),
    'vendor_contact',(select contact from public.vendors where organization_id=p_org and id=doc.vendor_id),
    'vendor_phone',(select phone from public.vendors where organization_id=p_org and id=doc.vendor_id),
    'recorded_by',(select coalesce(nullif(m.full_name,''),s.user_code) from public.organization_memberships m left join public.staff_roles s on s.user_id=m.user_id where m.organization_id=p_org and m.user_id=doc.created_by),
    'items',$new$);
  if definition=original then raise exception 'PURCHASE_DETAIL_CHANGED'; end if;
  execute definition;
end $$;
commit;
