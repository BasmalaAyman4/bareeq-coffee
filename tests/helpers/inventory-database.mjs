import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
export const ids = {
  owner: '10000000-0000-4000-8000-000000000001',
  cashier: '10000000-0000-4000-8000-000000000002',
  manager: '10000000-0000-4000-8000-000000000003',
  other: '10000000-0000-4000-8000-000000000004',
  branch: '20000000-0000-4000-8000-000000000001',
  branch2: '20000000-0000-4000-8000-000000000002',
  otherBranch: '20000000-0000-4000-8000-000000000003',
  otherOrg: '30000000-0000-4000-8000-000000000002',
};
export async function inventoryDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
 grant usage on schema auth,private,public to authenticated;
 create table auth.users(id uuid primary key);
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create table public.branches(id uuid primary key,name text,active boolean not null default true);
 grant select on public.branches to authenticated;
 create table public.staff_roles(user_id uuid primary key references auth.users,role text,active boolean default true,must_change_password boolean default false);
 insert into auth.users values('${ids.owner}'),('${ids.cashier}'),('${ids.manager}'),('${ids.other}');
 insert into auth.sessions(id,user_id) select id,id from auth.users;
 insert into public.branches(id,name) values('${ids.branch}','Local A'),('${ids.branch2}','Local B');
 insert into public.staff_roles(user_id,role) values('${ids.owner}','founder'),('${ids.cashier}','cashier');`);
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203032320_tenant_foundation.sql',
      'utf8',
    ),
  );
  const org = (await db.query('select id from public.organizations')).rows[0]
    .id;
  await db.exec(`insert into public.organizations(id,slug,name,status) values('${ids.otherOrg}','other-cafe','Other cafe','active');
 insert into public.organization_settings(organization_id,display_name) values('${ids.otherOrg}','Other cafe');
 insert into public.branches(id,name) values('${ids.otherBranch}','Other branch');
 insert into public.organization_branches values('${ids.otherOrg}','${ids.otherBranch}',true);
 insert into public.organization_memberships(organization_id,user_id,role,all_branches) values('${ids.otherOrg}','${ids.other}','owner',true),('${org}','${ids.manager}','inventory_manager',false);
 insert into public.membership_branches values('${org}','${ids.manager}','${ids.branch}');
 update public.feature_entitlements set enabled=true where feature in ('inventory','procurement');
 insert into public.feature_entitlements(organization_id,feature,enabled) values('${ids.otherOrg}','inventory',true),('${ids.otherOrg}','procurement',true);`);
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203034220_inventory_procurement.sql',
      'utf8',
    ),
  );
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203034844_inventory_queries.sql',
      'utf8',
    ),
  );
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261204175908_numeric_piece_validation.sql',
      'utf8',
    ),
  );
  async function asUser(user, fn) {
    await db.exec('reset role');
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [
        user,
        JSON.stringify({ session_id: user, user_metadata: { role: 'owner' } }),
      ],
    );
    await db.exec('set role authenticated');
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
    }
  }
  async function command(
    action,
    p,
    { key = crypto.randomUUID(), user = ids.owner, organization = org } = {},
  ) {
    return asUser(
      user,
      async () =>
        (
          await db.query(
            'select public.inventory_command($1,$2,$3,$4) result',
            [organization, action, key, JSON.stringify(p)],
          )
        ).rows[0].result,
    );
  }
  return { db, org, asUser, command };
}
