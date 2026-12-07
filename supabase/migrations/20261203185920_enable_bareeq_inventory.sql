begin;
update public.feature_entitlements e set enabled=true from private.legacy_organization l where e.organization_id=l.organization_id and e.feature in ('inventory','procurement');
commit;
