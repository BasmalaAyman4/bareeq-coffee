begin;
create table public.measurement_units (
 id text primary key, dimension text not null check(dimension in ('mass','volume','count')),
 base_factor numeric(20,6) not null check(base_factor>0 and base_factor<1000000000)
);
insert into public.measurement_units values ('g','mass',1),('kg','mass',1000),('ml','volume',1),('l','volume',1000),('piece','count',1);
create table public.inventory_items (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations,
 sku text not null check(length(trim(sku)) between 1 and 64), name text not null check(length(trim(name)) between 1 and 120),
 name_ar text not null default '' check(length(name_ar)<=120), category text not null default '' check(length(category)<=80),
 base_unit text not null references public.measurement_units check(base_unit in ('g','ml','piece')),
 minimum_quantity numeric(20,6) not null default 0 check(minimum_quantity>=0 and minimum_quantity<1000000000),
 active boolean not null default true, version bigint not null default 1, created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,sku)
);
create table public.vendors (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations,
 name text not null check(length(trim(name)) between 1 and 120), contact text not null default '' check(length(contact)<=120),
 phone text not null default '' check(length(phone)<=40), email text not null default '' check(length(email)<=254),
 address text not null default '' check(length(address)<=500), notes text not null default '' check(length(notes)<=1000),
 payment_terms text not null default '' check(length(payment_terms)<=300), active boolean not null default true,
 version bigint not null default 1, created_at timestamptz not null default now(), unique(organization_id,id)
);
create index vendors_org_name on public.vendors(organization_id,name,id);
create table public.vendor_items (
 organization_id uuid not null, vendor_id uuid not null, item_id uuid not null,
 purchase_label text not null check(length(trim(purchase_label)) between 1 and 60),
 unit_id text not null references public.measurement_units,
 pack_size numeric(20,6) not null check(pack_size>0 and pack_size<1000000),
 quoted_cost_minor numeric(24,6) not null check(quoted_cost_minor>=0 and quoted_cost_minor<1000000000000),
 vendor_code text not null default '' check(length(vendor_code)<=80), preferred boolean not null default false,
 version bigint not null default 1,
 primary key(organization_id,vendor_id,item_id),
 foreign key(organization_id,vendor_id) references public.vendors(organization_id,id),
 foreign key(organization_id,item_id) references public.inventory_items(organization_id,id)
);
create index vendor_items_item on public.vendor_items(organization_id,item_id);
create unique index vendor_items_preferred on public.vendor_items(organization_id,item_id) where preferred;
create table public.stock_balances (
 organization_id uuid not null, branch_id uuid not null, item_id uuid not null,
 quantity numeric(20,6) not null default 0 check(quantity>=0 and quantity<100000000000),
 reserved_quantity numeric(20,6) not null default 0 check(reserved_quantity>=0 and reserved_quantity<=quantity),
 value_minor numeric(24,6) not null default 0 check(value_minor>=0 and value_minor<1000000000000000),
 updated_at timestamptz not null default now(),
 primary key(organization_id,branch_id,item_id),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id),
 foreign key(organization_id,item_id) references public.inventory_items(organization_id,id),
 check(quantity<>0 or value_minor=0)
);
create index stock_balances_item on public.stock_balances(organization_id,item_id,branch_id);
create table public.purchases (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, branch_id uuid not null, vendor_id uuid not null,
 number bigint generated always as identity, status text not null default 'draft' check(status in ('draft','ordered','partially_received','received','cancelled')),
 reference text not null default '' check(length(reference)<=120), notes text not null default '' check(length(notes)<=1000),
 purchase_date date not null default current_date, expected_date date,
 total_minor numeric(24,6) not null default 0 check(total_minor>=0 and total_minor<1000000000000000),
 additional_cost_minor numeric(24,6) not null default 0 check(additional_cost_minor>=0 and additional_cost_minor<1000000000000),
 created_by uuid not null references auth.users, created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id),
 foreign key(organization_id,vendor_id) references public.vendors(organization_id,id)
);
create index purchases_branch_recent on public.purchases(organization_id,branch_id,created_at desc,id);
create index purchases_vendor on public.purchases(organization_id,vendor_id);
create table public.purchase_items (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, purchase_id uuid not null, item_id uuid not null,
 item_name text not null, purchase_label text not null, base_unit text not null,
 base_factor numeric(20,6) not null check(base_factor>0 and base_factor<1000000000),
 ordered_quantity numeric(20,6) not null check(ordered_quantity>0 and ordered_quantity<1000000),
 received_quantity numeric(20,6) not null default 0 check(received_quantity>=0 and received_quantity<=ordered_quantity),
 unit_cost_minor numeric(24,6) not null check(unit_cost_minor>=0 and unit_cost_minor<1000000000000),
 discount_minor numeric(24,6) not null default 0 check(discount_minor>=0),
 tax_minor numeric(24,6) not null default 0 check(tax_minor>=0 and tax_minor<1000000000000),
 landed_total_minor numeric(24,6) not null check(landed_total_minor>=0),
 unique(organization_id,id), unique(organization_id,id,purchase_id), unique(purchase_id,item_id),
 foreign key(organization_id,purchase_id) references public.purchases(organization_id,id),
 foreign key(organization_id,item_id) references public.inventory_items(organization_id,id),
 check(discount_minor<=ordered_quantity*unit_cost_minor)
);
create index purchase_items_item on public.purchase_items(organization_id,item_id);
create table public.purchase_receipts (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, purchase_id uuid not null,
 created_by uuid not null references auth.users, created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,id,purchase_id), foreign key(organization_id,purchase_id) references public.purchases(organization_id,id)
);
create index purchase_receipts_purchase on public.purchase_receipts(organization_id,purchase_id);
create table public.purchase_receipt_items (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, purchase_id uuid not null, receipt_id uuid not null, purchase_item_id uuid not null,
 quantity numeric(20,6) not null check(quantity>0 and quantity<1000000),
 base_quantity numeric(20,6) not null check(base_quantity>0),
 value_minor numeric(24,6) not null check(value_minor>=0),
 unique(organization_id,id), unique(receipt_id,purchase_item_id),
 foreign key(organization_id,receipt_id,purchase_id) references public.purchase_receipts(organization_id,id,purchase_id),
 foreign key(organization_id,purchase_item_id,purchase_id) references public.purchase_items(organization_id,id,purchase_id)
);
create index purchase_receipt_items_line on public.purchase_receipt_items(organization_id,purchase_item_id);
create table public.stock_movements (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, branch_id uuid not null, item_id uuid not null,
 kind text not null check(kind in ('opening','purchase_receipt','purchase_return','waste','adjustment')),
 quantity_change numeric(20,6) not null check(quantity_change<>0 and abs(quantity_change)<100000000000),
 value_change_minor numeric(24,6) not null check(abs(value_change_minor)<1000000000000000),
 reference_id uuid not null, reason text not null check(length(trim(reason)) between 1 and 500),
 actor_id uuid not null references auth.users, created_at timestamptz not null default now(),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id),
 foreign key(organization_id,item_id) references public.inventory_items(organization_id,id),
 unique(organization_id,reference_id,item_id,kind),
 check((quantity_change>0 and value_change_minor>=0) or (quantity_change<0 and value_change_minor<=0))
);
create index stock_movements_recent on public.stock_movements(organization_id,branch_id,created_at desc,id);
create index stock_movements_item on public.stock_movements(organization_id,branch_id,item_id);
create table public.purchase_returns (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, receipt_item_id uuid not null,
 quantity numeric(20,6) not null check(quantity>0), vendor_credit_minor numeric(24,6) not null check(vendor_credit_minor>=0),
 reason text not null, actor_id uuid not null references auth.users, created_at timestamptz not null default now(),
 foreign key(organization_id,receipt_item_id) references public.purchase_receipt_items(organization_id,id)
);
create index purchase_returns_receipt_item on public.purchase_returns(organization_id,receipt_item_id);
create table private.inventory_requests (
 organization_id uuid not null references public.organizations, key uuid not null,
 action text not null, payload jsonb not null, response jsonb not null,
 created_at timestamptz not null default now(), primary key(organization_id,key)
);
alter table private.inventory_requests enable row level security;
revoke all on private.inventory_requests from public,anon,authenticated;

create function private.inventory_enabled(p_org uuid,p_feature text default 'inventory') returns boolean
language sql stable security definer set search_path='' as $$
 select private.organization_can(p_org,'inventory.read') and exists(select 1 from public.feature_entitlements
 where organization_id=p_org and feature=p_feature and enabled and (valid_until is null or valid_until>now()))
$$;
revoke all on function private.inventory_enabled(uuid,text) from public,anon;
grant execute on function private.inventory_enabled(uuid,text) to authenticated;

-- Financial/stock tables cannot be modified through PostgREST table writes.
do $$ declare t text; begin
 foreach t in array array['measurement_units','inventory_items','vendors','vendor_items','stock_balances','purchases','purchase_items','purchase_receipts','purchase_receipt_items','stock_movements','purchase_returns'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
 foreach t in array array['inventory_items','vendors','vendor_items'] loop
  execute format('create policy inventory_read on public.%I for select to authenticated using(private.inventory_enabled(organization_id))',t);
 end loop;
 foreach t in array array['stock_balances','purchases','stock_movements'] loop
  execute format('create policy inventory_read on public.%I for select to authenticated using(private.inventory_enabled(organization_id) and private.organization_can(organization_id,''inventory.read'',branch_id))',t);
 end loop;
end $$;
create policy units_read on public.measurement_units for select to authenticated using(exists(select 1 from public.organization_memberships m where private.inventory_enabled(m.organization_id)));
create policy purchase_lines_read on public.purchase_items for select to authenticated using(exists(select 1 from public.purchases p where p.id=purchase_id));
create policy purchase_receipts_read on public.purchase_receipts for select to authenticated using(exists(select 1 from public.purchases p where p.id=purchase_id));
create policy receipt_lines_read on public.purchase_receipt_items for select to authenticated using(exists(select 1 from public.purchase_receipts r where r.id=receipt_id));
create policy returns_read on public.purchase_returns for select to authenticated using(exists(select 1 from public.purchase_receipt_items r where r.id=receipt_item_id));

create function private.inventory_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'IMMUTABLE_INVENTORY_RECORD'; end $$;
revoke all on function private.inventory_immutable() from public,anon,authenticated;
create trigger immutable_stock_movements before update or delete on public.stock_movements for each row execute function private.inventory_immutable();
create trigger immutable_receipts before update or delete on public.purchase_receipts for each row execute function private.inventory_immutable();
create trigger immutable_receipt_items before update or delete on public.purchase_receipt_items for each row execute function private.inventory_immutable();
create trigger immutable_returns before update or delete on public.purchase_returns for each row execute function private.inventory_immutable();

create function private.inventory_keys(p jsonb,allowed text[]) returns void language plpgsql set search_path='' as $$
begin
 if jsonb_typeof(p) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p) k where not(k=any(allowed))) then raise exception 'INVALID_FIELDS'; end if;
end $$;
-- Decimal strings survive browser JSON without floating-point authority.
create function private.inventory_number(p jsonb,k text,p_default numeric default null) returns numeric language plpgsql immutable set search_path='' as $$
declare value text=p->>k; n numeric;
begin
 if value is null then if p_default is not null then return p_default; end if; raise exception 'NUMBER_REQUIRED'; end if;
 if value !~ '^-?[0-9]{1,12}(\.[0-9]{1,6})?$' then raise exception 'INVALID_NUMBER'; end if;
 n=value::numeric; return n;
end $$;
revoke all on function private.inventory_keys(jsonb,text[]),private.inventory_number(jsonb,text,numeric) from public,anon,authenticated;

-- Internal stock primitive. Caller owns permission, idempotency and document locks.
-- Lock order: purchase document, then balance rows in item UUID order.
create function private.inventory_move(p_org uuid,p_branch uuid,p_item uuid,p_kind text,p_quantity numeric,p_incoming_value numeric,p_ref uuid,p_reason text)
returns uuid language plpgsql set search_path='' as $$
declare b public.stock_balances; cost numeric; movement uuid;
begin
 if p_quantity is null or p_quantity=0 or abs(p_quantity)>=100000000000 or p_quantity::text in ('NaN','Infinity','-Infinity') then raise exception 'INVALID_QUANTITY'; end if;
 if exists(select 1 from public.inventory_items where id=p_item and base_unit='piece') and p_quantity<>trunc(p_quantity) then raise exception 'WHOLE_PIECES_REQUIRED'; end if;
 insert into public.stock_balances(organization_id,branch_id,item_id) values(p_org,p_branch,p_item) on conflict do nothing;
 select * into b from public.stock_balances where organization_id=p_org and branch_id=p_branch and item_id=p_item for update;
 if b.quantity-b.reserved_quantity+p_quantity<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
 if p_quantity>0 then
  if p_incoming_value is null or p_incoming_value<0 or p_incoming_value>=1000000000000000 then raise exception 'INVALID_COST'; end if;
  cost=round(p_incoming_value,6);
 else
  cost=case when -p_quantity=b.quantity then -b.value_minor else -round((-p_quantity)*b.value_minor/nullif(b.quantity,0),6) end;
 end if;
 insert into public.stock_movements(organization_id,branch_id,item_id,kind,quantity_change,value_change_minor,reference_id,reason,actor_id)
 values(p_org,p_branch,p_item,p_kind,p_quantity,cost,p_ref,p_reason,auth.uid()) returning id into movement;
 update public.stock_balances set quantity=quantity+p_quantity,value_minor=value_minor+cost,updated_at=now()
 where organization_id=p_org and branch_id=p_branch and item_id=p_item;
 return movement;
end $$;
revoke all on function private.inventory_move(uuid,uuid,uuid,text,numeric,numeric,uuid,text) from public,anon,authenticated;

create function private.inventory_command(p_org uuid,p_action text,p_key uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare permission_name text; branch uuid; old_request private.inventory_requests; result jsonb;
 item public.inventory_items; vendor public.vendors; link public.vendor_items; po public.purchases;
 line public.purchase_items; ri public.purchase_receipt_items; data jsonb; row_id uuid; receipt_id uuid;
 quantity numeric; factor numeric; unit_cost numeric; discount numeric; tax numeric; extra numeric;
 subtotal numeric=0; allocation numeric=0; allocated numeric=0; total numeric=0; received_value numeric;
 line_count integer; position integer=0; returned numeric;
begin
 if p_action is null or p_key is null or p_org is null then raise exception 'INVALID_REQUEST'; end if;
 if not private.inventory_enabled(p_org) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 permission_name=case p_action when 'item.save' then 'inventory.manage' when 'vendor.save' then 'vendors.manage'
 when 'vendor_item.save' then 'vendors.manage' when 'opening' then 'inventory.adjust' when 'adjustment' then 'inventory.adjust'
 when 'waste' then 'waste.record' when 'purchase.create' then 'purchases.receive' when 'purchase.order' then 'purchases.receive'
 when 'purchase.cancel' then 'purchases.receive' when 'purchase.receive' then 'purchases.receive' when 'purchase.return' then 'purchases.receive' end;
 if permission_name is null then raise exception 'INVALID_ACTION'; end if;
 perform private.inventory_keys(p,array['id','version','branch_id','name','name_ar','sku','category','base_unit','minimum_quantity','active','contact','phone','email','address','notes','payment_terms','vendor_id','item_id','unit_id','pack_size','purchase_label','quoted_cost_minor','vendor_code','preferred','quantity','unit_cost_minor','reason','reference','purchase_date','expected_date','additional_cost_minor','items','receipt_item_id']);
 branch=(p->>'branch_id')::uuid;
 if p_action in ('opening','adjustment','waste','purchase.create') and branch is null then raise exception 'BRANCH_REQUIRED'; end if;
 if p_action in ('purchase.order','purchase.cancel','purchase.receive') then
  select * into po from public.purchases where organization_id=p_org and id=(p->>'id')::uuid;
  if not found then raise exception 'NOT_FOUND'; end if; branch=po.branch_id;
 elsif p_action='purchase.return' then
  select * into ri from public.purchase_receipt_items where organization_id=p_org and id=(p->>'receipt_item_id')::uuid;
  if not found then raise exception 'NOT_FOUND'; end if;
  select pi.* into line from public.purchase_items pi where pi.id=ri.purchase_item_id;
  select * into po from public.purchases where id=line.purchase_id; branch=po.branch_id;
 end if;
 if not private.organization_can(p_org,permission_name,branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_action like 'purchase.%' and not private.inventory_enabled(p_org,'procurement') then raise exception 'FEATURE_DISABLED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
 select * into old_request from private.inventory_requests where organization_id=p_org and key=p_key;
 if found then
  if old_request.action<>p_action or old_request.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  return old_request.response;
 end if;
 if p_action='item.save' then
  perform private.inventory_keys(p,array['id','version','name','name_ar','sku','category','base_unit','minimum_quantity','active']);
  if p ? 'id' then
   select * into item from public.inventory_items where organization_id=p_org and id=(p->>'id')::uuid for update;
   if not found then raise exception 'NOT_FOUND'; end if;
   if (p->>'version')::bigint is distinct from item.version then raise exception 'VERSION_CONFLICT'; end if;
   if p->>'base_unit' is distinct from item.base_unit then raise exception 'BASE_UNIT_IMMUTABLE'; end if;
   update public.inventory_items set name=trim(p->>'name'),name_ar=coalesce(p->>'name_ar',''),sku=trim(p->>'sku'),category=coalesce(p->>'category',''),minimum_quantity=private.inventory_number(p,'minimum_quantity',0),active=coalesce((p->>'active')::boolean,true),version=version+1
   where id=item.id returning * into item;
  else
   insert into public.inventory_items(organization_id,name,name_ar,sku,category,base_unit,minimum_quantity)
   values(p_org,trim(p->>'name'),coalesce(p->>'name_ar',''),trim(p->>'sku'),coalesce(p->>'category',''),p->>'base_unit',private.inventory_number(p,'minimum_quantity',0)) returning * into item;
  end if; result=to_jsonb(item);
 elsif p_action='vendor.save' then
  perform private.inventory_keys(p,array['id','version','name','contact','phone','email','address','notes','payment_terms','active']);
  if p ? 'id' then
   select * into vendor from public.vendors where organization_id=p_org and id=(p->>'id')::uuid for update;
   if not found then raise exception 'NOT_FOUND'; end if;
   if (p->>'version')::bigint is distinct from vendor.version then raise exception 'VERSION_CONFLICT'; end if;
   update public.vendors set name=trim(p->>'name'),contact=coalesce(p->>'contact',''),phone=coalesce(p->>'phone',''),email=coalesce(p->>'email',''),address=coalesce(p->>'address',''),notes=coalesce(p->>'notes',''),payment_terms=coalesce(p->>'payment_terms',''),active=coalesce((p->>'active')::boolean,true),version=version+1 where id=vendor.id returning * into vendor;
  else
   insert into public.vendors(organization_id,name,contact,phone,email,address,notes,payment_terms) values(p_org,trim(p->>'name'),coalesce(p->>'contact',''),coalesce(p->>'phone',''),coalesce(p->>'email',''),coalesce(p->>'address',''),coalesce(p->>'notes',''),coalesce(p->>'payment_terms','')) returning * into vendor;
  end if; result=to_jsonb(vendor);
 elsif p_action='vendor_item.save' then
  perform private.inventory_keys(p,array['vendor_id','item_id','version','purchase_label','unit_id','pack_size','quoted_cost_minor','vendor_code','preferred']);
  select * into item from public.inventory_items where organization_id=p_org and id=(p->>'item_id')::uuid and active for update;
  if not found or not exists(select 1 from public.vendors where organization_id=p_org and id=(p->>'vendor_id')::uuid and active) then raise exception 'NOT_FOUND'; end if;
  if not exists(select 1 from public.measurement_units u join public.measurement_units b on b.id=item.base_unit where u.id=p->>'unit_id' and u.dimension=b.dimension) then raise exception 'INCOMPATIBLE_UNIT'; end if;
  select * into link from public.vendor_items where organization_id=p_org and vendor_id=(p->>'vendor_id')::uuid and item_id=item.id for update;
  if found and (p->>'version')::bigint is distinct from link.version then raise exception 'VERSION_CONFLICT'; end if;
  if coalesce((p->>'preferred')::boolean,false) then update public.vendor_items set preferred=false,version=version+1 where organization_id=p_org and item_id=item.id and vendor_id<>(p->>'vendor_id')::uuid and preferred; end if;
  insert into public.vendor_items(organization_id,vendor_id,item_id,purchase_label,unit_id,pack_size,quoted_cost_minor,vendor_code,preferred)
  values(p_org,(p->>'vendor_id')::uuid,item.id,p->>'purchase_label',p->>'unit_id',private.inventory_number(p,'pack_size'),private.inventory_number(p,'quoted_cost_minor'),coalesce(p->>'vendor_code',''),coalesce((p->>'preferred')::boolean,false))
  on conflict(organization_id,vendor_id,item_id) do update set purchase_label=excluded.purchase_label,unit_id=excluded.unit_id,pack_size=excluded.pack_size,quoted_cost_minor=excluded.quoted_cost_minor,vendor_code=excluded.vendor_code,preferred=excluded.preferred,version=public.vendor_items.version+1 returning * into link;
  result=to_jsonb(link);
 elsif p_action in ('opening','adjustment','waste') then
  perform private.inventory_keys(p,array['branch_id','item_id','quantity','unit_cost_minor','reason']);
  select * into item from public.inventory_items where organization_id=p_org and id=(p->>'item_id')::uuid and active for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  quantity=private.inventory_number(p,'quantity');
  if p_action='waste' then if quantity<=0 then raise exception 'INVALID_QUANTITY'; end if; quantity=-quantity; end if;
  if p_action='opening' and (quantity<=0 or exists(select 1 from public.stock_movements where organization_id=p_org and branch_id=branch and item_id=item.id)) then raise exception 'OPENING_STOCK_ALREADY_RECORDED_OR_INVALID'; end if;
  row_id=private.inventory_move(p_org,branch,item.id,p_action,quantity,case when quantity>0 then quantity*private.inventory_number(p,'unit_cost_minor') end,p_key,trim(p->>'reason'));
  result=jsonb_build_object('id',row_id);
 elsif p_action='purchase.create' then
  perform private.inventory_keys(p,array['branch_id','vendor_id','reference','notes','purchase_date','expected_date','additional_cost_minor','items']);
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 100 then raise exception 'INVALID_ITEMS'; end if;
  if not exists(select 1 from public.vendors where organization_id=p_org and id=(p->>'vendor_id')::uuid and active) then raise exception 'NOT_FOUND'; end if;
  extra=private.inventory_number(p,'additional_cost_minor',0);
  insert into public.purchases(organization_id,branch_id,vendor_id,reference,notes,purchase_date,expected_date,additional_cost_minor,created_by)
  values(p_org,branch,(p->>'vendor_id')::uuid,coalesce(p->>'reference',''),coalesce(p->>'notes',''),coalesce((p->>'purchase_date')::date,(now() at time zone (select timezone from public.organization_settings where organization_id=p_org))::date),(p->>'expected_date')::date,extra,auth.uid()) returning * into po;
  for data in select value from jsonb_array_elements(p->'items') order by value->>'item_id' loop
   perform private.inventory_keys(data,array['item_id','quantity','unit_cost_minor','discount_minor','tax_minor']);
   select * into item from public.inventory_items where organization_id=p_org and id=(data->>'item_id')::uuid and active for share;
   if not found then raise exception 'NOT_FOUND'; end if;
   select * into link from public.vendor_items where organization_id=p_org and vendor_id=po.vendor_id and item_id=item.id;
   if not found then raise exception 'VENDOR_ITEM_REQUIRED'; end if;
   select u.base_factor*link.pack_size into factor from public.measurement_units u where u.id=link.unit_id;
   quantity=private.inventory_number(data,'quantity'); unit_cost=private.inventory_number(data,'unit_cost_minor');
   discount=private.inventory_number(data,'discount_minor',0); tax=private.inventory_number(data,'tax_minor',0);
   insert into public.purchase_items(organization_id,purchase_id,item_id,item_name,purchase_label,base_unit,base_factor,ordered_quantity,unit_cost_minor,discount_minor,tax_minor,landed_total_minor)
   values(p_org,po.id,item.id,item.name,link.purchase_label,item.base_unit,factor,quantity,unit_cost,discount,tax,quantity*unit_cost-discount+tax);
   subtotal=subtotal+quantity*unit_cost-discount+tax;
  end loop;
  if extra>0 and subtotal=0 then raise exception 'CANNOT_ALLOCATE_COST'; end if;
  line_count=jsonb_array_length(p->'items');
  for line in select * from public.purchase_items where purchase_id=po.id order by item_id loop
   position=position+1;
   allocation=case when position=line_count then extra-allocated when subtotal=0 then 0 else trunc(extra*line.landed_total_minor/subtotal,6) end;
   update public.purchase_items set landed_total_minor=landed_total_minor+allocation where id=line.id;
   allocated=allocated+allocation;
  end loop;
  update public.purchases set total_minor=subtotal+extra where id=po.id returning * into po;
  result=to_jsonb(po);
 elsif p_action in ('purchase.order','purchase.cancel','purchase.receive') then
  perform private.inventory_keys(p,case when p_action='purchase.receive' then array['id','items'] else array['id'] end);
  select * into po from public.purchases where id=po.id for update;
  if p_action='purchase.order' then
   if po.status<>'draft' then raise exception 'INVALID_TRANSITION'; end if;
   update public.purchases set status='ordered' where id=po.id returning * into po; result=to_jsonb(po);
  elsif p_action='purchase.cancel' then
   if po.status not in ('draft','ordered') then raise exception 'INVALID_TRANSITION'; end if;
   update public.purchases set status='cancelled' where id=po.id returning * into po; result=to_jsonb(po);
  else
   if po.status not in ('ordered','partially_received') then raise exception 'INVALID_TRANSITION'; end if;
   if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 100 then raise exception 'INVALID_ITEMS'; end if;
   insert into public.purchase_receipts(organization_id,purchase_id,created_by) values(p_org,po.id,auth.uid()) returning id into receipt_id;
   for data in select value from jsonb_array_elements(p->'items') order by value->>'item_id' loop
    perform private.inventory_keys(data,array['item_id','quantity']);
    select * into line from public.purchase_items where purchase_id=po.id and item_id=(data->>'item_id')::uuid;
    if not found then raise exception 'INVALID_ITEM'; end if;
    perform 1 from public.inventory_items where id=line.item_id and active for update;
    if not found then raise exception 'ITEM_INACTIVE'; end if;
    quantity=private.inventory_number(data,'quantity');
    if quantity<=0 or quantity+line.received_quantity>line.ordered_quantity then raise exception 'INVALID_RECEIVED_QUANTITY'; end if;
    if quantity*line.base_factor<>round(quantity*line.base_factor,6) then raise exception 'QUANTITY_PRECISION_EXCEEDED'; end if;
    -- Allocate the final rounding remainder to the final receipt, so total value reconciles exactly.
    received_value=case when quantity+line.received_quantity=line.ordered_quantity then line.landed_total_minor-coalesce((select sum(value_minor) from public.purchase_receipt_items where purchase_item_id=line.id),0)
      else round(line.landed_total_minor*quantity/line.ordered_quantity,6) end;
    insert into public.purchase_receipt_items(organization_id,purchase_id,receipt_id,purchase_item_id,quantity,base_quantity,value_minor)
    values(p_org,po.id,receipt_id,line.id,quantity,quantity*line.base_factor,received_value);
    perform private.inventory_move(p_org,po.branch_id,line.item_id,'purchase_receipt',quantity*line.base_factor,received_value,receipt_id,'Purchase #'||po.number);
    update public.purchase_items set received_quantity=received_quantity+quantity where id=line.id;
   end loop;
   update public.purchases set status=case when exists(select 1 from public.purchase_items where purchase_id=po.id and received_quantity<ordered_quantity) then 'partially_received' else 'received' end where id=po.id;
   result=jsonb_build_object('id',receipt_id,'purchase_id',po.id);
  end if;
 elsif p_action='purchase.return' then
  perform private.inventory_keys(p,array['receipt_item_id','quantity','reason']);
  perform 1 from public.purchases where id=po.id for update;
  quantity=private.inventory_number(p,'quantity');
  select coalesce(sum(r.quantity),0) into returned from public.purchase_returns r where r.receipt_item_id=ri.id;
  if quantity<=0 or returned+quantity>ri.quantity then raise exception 'INVALID_RETURN_QUANTITY'; end if;
  -- Credit is historical invoice cost; stock exits at current carrying average.
  insert into public.purchase_returns(organization_id,receipt_item_id,quantity,vendor_credit_minor,reason,actor_id)
  values(p_org,ri.id,quantity,case when returned+quantity=ri.quantity then ri.value_minor-coalesce((select sum(vendor_credit_minor) from public.purchase_returns where receipt_item_id=ri.id),0) else round(ri.value_minor*quantity/ri.quantity,6) end,trim(p->>'reason'),auth.uid()) returning id into row_id;
  perform private.inventory_move(p_org,po.branch_id,line.item_id,'purchase_return',quantity*line.base_factor*-1,null,row_id,trim(p->>'reason'));
  result=jsonb_build_object('id',row_id);
 end if;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,auth.uid(),'inventory.'||p_action,jsonb_build_object('key',p_key,'result',result));
 insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,p_action,p,result);
 return result;
end $$;
revoke all on function private.inventory_command(uuid,text,uuid,jsonb) from public,anon;
grant execute on function private.inventory_command(uuid,text,uuid,jsonb) to authenticated;
create function public.inventory_command(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.inventory_command(p_org,p_action,p_key,p)$$;
revoke all on function public.inventory_command(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.inventory_command(uuid,text,uuid,jsonb) to authenticated;
commit;
