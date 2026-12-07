begin;
-- Each physical measurement has its own locked cutoff. Approval applies only
-- the observed variance, preserving receipts/sales after that measurement.
create table public.stock_counts (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 branch_id uuid not null, status text not null default 'draft' check(status in ('draft','in_progress','pending','approved','cancelled')),
 notes text not null default '' check(length(notes)<=1000), created_by uuid not null references auth.users,
 created_at timestamptz not null default now(), approved_by uuid references auth.users, approved_at timestamptz,
 unique(organization_id,id), foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
create index stock_counts_recent on public.stock_counts(organization_id,branch_id,created_at desc,id);
create table public.stock_count_lines (
 organization_id uuid not null, count_id uuid not null, item_id uuid not null,
 expected numeric(20,6), actual numeric(20,6) check(actual>=0 and actual<100000000000),
 unit_cost_minor numeric(24,6), measured_at timestamptz, measured_by uuid references auth.users,
 primary key(count_id,item_id), foreign key(organization_id,count_id) references public.stock_counts(organization_id,id),
 foreign key(organization_id,item_id) references public.inventory_items(organization_id,id)
);
create table public.operating_expenses (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, branch_id uuid not null,
 amount_minor numeric(24,6) not null check(amount_minor>0 and amount_minor<1000000000000),
 category text not null check(category in ('rent','salaries','electricity','water','internet','maintenance','marketing','transport','other')),
 payment_method text not null check(payment_method in ('cash','card','bank','instapay')),
 expense_date date not null, description text not null check(length(trim(description)) between 1 and 500),
 created_by uuid not null references auth.users, created_at timestamptz not null default now(),
 voided_at timestamptz, voided_by uuid references auth.users, void_reason text,
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
create index expenses_period on public.operating_expenses(organization_id,branch_id,expense_date desc,id);
create table public.recipe_versions (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations,
 product_id text not null references public.products, variant_id uuid references public.variants,
 modifier_id uuid references public.modifiers, fulfillment text not null default 'all' check(fulfillment in ('all','counter','collection','delivery')),
 version integer not null check(version>0), tracked boolean not null default true,
 ingredients jsonb not null check(jsonb_typeof(ingredients)='array'),
 created_by uuid not null references auth.users, created_at timestamptz not null default now(),
 unique nulls not distinct(organization_id,product_id,variant_id,modifier_id,fulfillment,version)
);
create index recipes_latest on public.recipe_versions(organization_id,product_id,version desc);
create trigger immutable_recipe_versions before update or delete on public.recipe_versions for each row execute function private.inventory_immutable();
-- Legacy catalogue ownership is explicit. A second tenant cannot reference it.
create table public.organization_products (
 organization_id uuid not null references public.organizations, product_id text not null unique references public.products,
 primary key(organization_id,product_id)
);
insert into public.organization_products select l.organization_id,p.id from private.legacy_organization l cross join public.products p;
alter table public.recipe_versions add foreign key(organization_id,product_id) references public.organization_products(organization_id,product_id);
do $$ declare t text; begin
 foreach t in array array['stock_counts','stock_count_lines','operating_expenses','recipe_versions','organization_products'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
create policy count_read on public.stock_counts for select to authenticated using(private.organization_can(organization_id,'counts.enter',branch_id));
create policy count_lines_read on public.stock_count_lines for select to authenticated using(exists(select 1 from public.stock_counts c where c.id=count_id));
create policy expense_read on public.operating_expenses for select to authenticated using(private.organization_can(organization_id,'expenses.manage',branch_id));
create policy recipe_read on public.recipe_versions for select to authenticated using(private.organization_can(organization_id,'recipes.manage'));
create policy org_products_read on public.organization_products for select to authenticated using(private.organization_can(organization_id,'recipes.manage'));

create function private.management_command(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare branch uuid; permission_name text; previous private.inventory_requests; result jsonb; doc public.stock_counts;
 line public.stock_count_lines; bal public.stock_balances; item public.inventory_items; row_id uuid; data jsonb;
 latest integer; quantity numeric; delta numeric; payload_lines jsonb='[]';
begin
 if p_key is null or p_org is null then raise exception 'INVALID_REQUEST'; end if;
 permission_name=case when p_action like 'count.%' then case when p_action='count.approve' then 'counts.approve' else 'counts.enter' end
 when p_action like 'expense.%' then 'expenses.manage' when p_action='recipe.save' then 'recipes.manage' end;
 if permission_name is null then raise exception 'INVALID_ACTION'; end if;
 branch=(p->>'branch_id')::uuid;
 if p_action like 'count.%' and p_action<>'count.create' then
 select * into doc from public.stock_counts where organization_id=p_org and id=(p->>'id')::uuid;
 if not found then raise exception 'NOT_FOUND'; end if; branch=doc.branch_id;
 elsif p_action='expense.void' then
 select branch_id into branch from public.operating_expenses where organization_id=p_org and id=(p->>'id')::uuid;
 if not found then raise exception 'NOT_FOUND'; end if;
 end if;
 if (p_action<>'recipe.save' and branch is null) or not private.organization_can(p_org,permission_name,branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if not exists(select 1 from public.feature_entitlements where organization_id=p_org and feature=case when p_action like 'count.%' then 'stock_counts' when p_action like 'expense.%' then 'expenses' else 'recipes' end and enabled and (valid_until is null or valid_until>now())) then raise exception 'FEATURE_DISABLED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
 select * into previous from private.inventory_requests where organization_id=p_org and key=p_key;
 if found then if previous.action<>'management.'||p_action or previous.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if; return previous.response; end if;
 if p_action='count.create' then
 perform private.inventory_keys(p,array['branch_id','notes']);
 insert into public.stock_counts(organization_id,branch_id,notes,created_by) values(p_org,branch,coalesce(p->>'notes',''),auth.uid()) returning id into row_id;
 insert into public.stock_count_lines(organization_id,count_id,item_id) select p_org,row_id,id from public.inventory_items where organization_id=p_org and active;
 if not found then raise exception 'NO_STOCK_ITEMS'; end if;
 result=jsonb_build_object('id',row_id);
 elsif p_action like 'count.%' then
 select * into doc from public.stock_counts where id=doc.id for update;
 if p_action='count.measure' then
 perform private.inventory_keys(p,array['id','item_id','quantity']);
 if doc.status not in ('draft','in_progress') then raise exception 'INVALID_TRANSITION'; end if;
 quantity=private.inventory_number(p,'quantity');
 select * into item from public.inventory_items where organization_id=p_org and id=(p->>'item_id')::uuid;
 if not found then raise exception 'NOT_FOUND'; end if;
 if item.base_unit='piece' and quantity<>trunc(quantity) then raise exception 'WHOLE_PIECES_REQUIRED'; end if;
 insert into public.stock_balances(organization_id,branch_id,item_id) values(p_org,branch,item.id) on conflict do nothing;
 select * into bal from public.stock_balances where organization_id=p_org and branch_id=branch and item_id=item.id for update;
 update public.stock_count_lines set expected=bal.quantity,actual=quantity,unit_cost_minor=case when bal.quantity>0 then bal.value_minor/bal.quantity else null end,measured_at=now(),measured_by=auth.uid() where count_id=doc.id and item_id=item.id;
 if not found then raise exception 'NOT_FOUND'; end if;
 update public.stock_counts set status='in_progress' where id=doc.id;
 elsif p_action='count.submit' then
 perform private.inventory_keys(p,array['id']);
 if doc.status<>'in_progress' or exists(select 1 from public.stock_count_lines where count_id=doc.id and actual is null) then raise exception 'COUNT_INCOMPLETE'; end if;
 update public.stock_counts set status='pending' where id=doc.id;
 elsif p_action='count.approve' then
 perform private.inventory_keys(p,array['id']);
 if doc.status<>'pending' then raise exception 'INVALID_TRANSITION'; end if;
 for line in select * from public.stock_count_lines where count_id=doc.id order by item_id loop
 delta=line.actual-line.expected;
 if delta<>0 then
 if delta>0 and line.unit_cost_minor is null then raise exception 'COST_REQUIRED_FOR_POSITIVE_VARIANCE'; end if;
 perform private.inventory_move(p_org,branch,line.item_id,'adjustment',delta,case when delta>0 then delta*line.unit_cost_minor end,doc.id,'Stock count '||doc.id);
 end if;
 end loop;
 update public.stock_counts set status='approved',approved_by=auth.uid(),approved_at=now() where id=doc.id;
 elsif p_action='count.cancel' then
 perform private.inventory_keys(p,array['id']);
 if doc.status not in ('draft','in_progress','pending') then raise exception 'INVALID_TRANSITION'; end if;
 update public.stock_counts set status='cancelled' where id=doc.id;
 else raise exception 'INVALID_ACTION'; end if;
 result=jsonb_build_object('id',doc.id);
 elsif p_action='expense.create' then
 perform private.inventory_keys(p,array['branch_id','amount_minor','category','payment_method','expense_date','description']);
 insert into public.operating_expenses(organization_id,branch_id,amount_minor,category,payment_method,expense_date,description,created_by)
 values(p_org,branch,private.inventory_number(p,'amount_minor'),p->>'category',p->>'payment_method',(p->>'expense_date')::date,p->>'description',auth.uid()) returning id into row_id;
 result=jsonb_build_object('id',row_id);
 elsif p_action='expense.void' then
 perform private.inventory_keys(p,array['id','reason']);
 if length(trim(coalesce(p->>'reason',''))) not between 3 and 500 then raise exception 'REASON_REQUIRED'; end if;
 update public.operating_expenses set voided_at=now(),voided_by=auth.uid(),void_reason=p->>'reason' where organization_id=p_org and id=(p->>'id')::uuid and voided_at is null returning id into row_id;
 if not found then raise exception 'ALREADY_VOIDED'; end if;
 result=jsonb_build_object('id',row_id);
 elsif p_action='recipe.save' then
 perform private.inventory_keys(p,array['product_id','variant_id','modifier_id','fulfillment','version','tracked','ingredients']);
 if not exists(select 1 from public.organization_products where organization_id=p_org and product_id=p->>'product_id') then raise exception 'NOT_FOUND'; end if;
 if p->>'variant_id' is not null and not exists(select 1 from public.variants where id=(p->>'variant_id')::uuid and product_id=p->>'product_id') then raise exception 'INVALID_VARIANT'; end if;
 if p->>'modifier_id' is not null and not exists(select 1 from public.product_modifiers where product_id=p->>'product_id' and modifier_id=(p->>'modifier_id')::uuid) then raise exception 'INVALID_MODIFIER'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||'recipe:'||(p->>'product_id'),0));
 select coalesce(max(version),0) into latest from public.recipe_versions where organization_id=p_org and product_id=p->>'product_id' and variant_id is not distinct from (p->>'variant_id')::uuid and modifier_id is not distinct from (p->>'modifier_id')::uuid and fulfillment=coalesce(p->>'fulfillment','all');
 if latest<>private.inventory_number(p,'version') then raise exception 'VERSION_CONFLICT'; end if;
 if jsonb_typeof(p->'ingredients') is distinct from 'array' or jsonb_array_length(p->'ingredients')>100 then raise exception 'INVALID_INGREDIENTS'; end if;
 if coalesce((p->>'tracked')::boolean,true) and jsonb_array_length(p->'ingredients')=0 then raise exception 'RECIPE_INCOMPLETE'; end if;
 if not coalesce((p->>'tracked')::boolean,true) and (jsonb_array_length(p->'ingredients')<>0 or p->>'modifier_id' is not null) then raise exception 'INVALID_UNTRACKED_RECIPE'; end if;
 for data in select value from jsonb_array_elements(p->'ingredients') loop
 perform private.inventory_keys(data,array['item_id','quantity','replaces_item_id']);
 select * into item from public.inventory_items where organization_id=p_org and id=(data->>'item_id')::uuid and active;
 if not found then raise exception 'INVALID_INGREDIENT'; end if;
 quantity=private.inventory_number(data,'quantity');
 if quantity<=0 or quantity>=1000000 then raise exception 'INVALID_QUANTITY'; end if;
 if item.base_unit='piece' and quantity<>trunc(quantity) then raise exception 'WHOLE_PIECES_REQUIRED'; end if;
 if data->>'replaces_item_id' is not null and (p->>'modifier_id' is null or not exists(select 1 from public.inventory_items where organization_id=p_org and id=(data->>'replaces_item_id')::uuid)) then raise exception 'INVALID_REPLACEMENT'; end if;
 payload_lines=payload_lines||jsonb_build_array(jsonb_build_object('item_id',item.id,'name',item.name,'base_unit',item.base_unit,'quantity',quantity,'replaces_item_id',data->>'replaces_item_id'));
 end loop;
 if exists(select 1 from jsonb_array_elements(payload_lines) x group by x->>'item_id' having count(*)>1) then raise exception 'DUPLICATE_INGREDIENT'; end if;
 insert into public.recipe_versions(organization_id,product_id,variant_id,modifier_id,fulfillment,version,tracked,ingredients,created_by)
 values(p_org,p->>'product_id',(p->>'variant_id')::uuid,(p->>'modifier_id')::uuid,coalesce(p->>'fulfillment','all'),latest+1,coalesce((p->>'tracked')::boolean,true),payload_lines,auth.uid()) returning id into row_id;
 result=jsonb_build_object('id',row_id,'version',latest+1);
 end if;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,auth.uid(),p_action,jsonb_build_object('key',p_key,'result',result));
 insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,'management.'||p_action,p,result);
 return result;
end $$;
revoke all on function private.management_command(uuid,text,uuid,jsonb) from public,anon;
grant execute on function private.management_command(uuid,text,uuid,jsonb) to authenticated;
create function public.management_command(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.management_command(p_org,p_action,p_key,p)$$;
revoke all on function public.management_command(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.management_command(uuid,text,uuid,jsonb) to authenticated;
commit;
