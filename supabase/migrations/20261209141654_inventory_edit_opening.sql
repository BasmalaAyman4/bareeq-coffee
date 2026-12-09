begin;

-- Compose the existing commands inside a single database transaction.
create or replace function private.inventory_create_with_opening(p_org uuid, p_action text, p_key uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  branch uuid := (p->>'branch_id')::uuid;
  previous private.inventory_requests;
  item jsonb;
  opening jsonb := p->'opening';
  editing boolean := p_action = 'item.edit_with_opening';
begin
  if p_key is null or p_action is null or p_action not in ('item.create_with_opening', 'item.edit_with_opening') then
    raise exception 'INVALID_REQUEST';
  end if;
  if branch is null or not private.inventory_enabled(p_org)
    or not private.organization_can(p_org, 'inventory.manage', branch)
    or not private.organization_can(p_org, 'inventory.adjust', branch) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  perform private.inventory_keys(p, array['branch_id','opening','name','name_ar','sku','category','base_unit','minimum_quantity']
    || case when editing then array['id','version','active'] else array[]::text[] end);
  if editing and (p->>'id' is null or p->>'version' is null) then
    raise exception 'INVALID_REQUEST';
  end if;
  perform private.inventory_keys(opening, array['quantity','unit_id','unit_cost_minor','notes']);
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || p_key::text, 0));
  select * into previous from private.inventory_requests where organization_id = p_org and key = p_key;
  if found then
    if previous.action <> p_action or previous.payload <> p then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;
    return previous.response;
  end if;

  item := private.inventory_command(p_org, 'item.save', gen_random_uuid(), p - 'branch_id' - 'opening');
  -- The metadata update holds the item lock. Also lock any existing balance
  -- before checking for stock that predates the movement ledger.
  if editing then
    perform 1 from public.stock_balances
      where organization_id = p_org and branch_id = branch and item_id = (item->>'id')::uuid
        and (quantity <> 0 or value_minor <> 0)
      for update;
    if found then raise exception 'OPENING_STOCK_ALREADY_RECORDED_OR_INVALID'; end if;
  end if;
  perform private.stock_entry(p_org, 'opening', gen_random_uuid(), opening || jsonb_build_object(
    'branch_id', branch, 'item_id', item->>'id', 'confirmed', true, 'reason', 'Opening stock'
  ));
  insert into private.inventory_requests(organization_id,key,action,payload,response)
    values(p_org,p_key,p_action,p,item);
  return item;
end $$;

commit;
