begin;
-- The deployed cashier uses this context only to discover its branch and
-- currency. Stock reads and commands retain their separate permission checks.
create or replace function public.inventory_context() returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('organization_id',o.id,'name',s.display_name,'currency',s.currency,'timezone',s.timezone,
 'procurement',private.inventory_enabled(o.id,'procurement'),
 'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',b.branch_id,'name',legacy.name) order by legacy.name),'[]'::jsonb)
 from public.organization_branches b join public.branches legacy on legacy.id=b.branch_id where b.organization_id=o.id and b.active))), '[]'::jsonb)
 from public.organizations o join public.organization_settings s on s.organization_id=o.id
 where private.inventory_enabled(o.id) or (
  private.organization_can(o.id,'organization.read') and exists(
   select 1 from public.organization_memberships m where m.organization_id=o.id
   and m.user_id=auth.uid() and m.role='cashier' and m.active and not m.must_change_password
  )
 )
$$;
commit;
