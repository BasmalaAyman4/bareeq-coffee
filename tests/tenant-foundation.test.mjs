import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL engine, isolated from production. The Auth fixture models only
// uid/jwt/session lookup; hosted GoTrue/PostgREST tests remain a release gate.
const ids = {
  owner: '10000000-0000-4000-8000-000000000001',
  cashier: '10000000-0000-4000-8000-000000000002',
  outsider: '10000000-0000-4000-8000-000000000003',
  branch: '20000000-0000-4000-8000-000000000001',
  branch2: '20000000-0000-4000-8000-000000000002',
  org2: '30000000-0000-4000-8000-000000000002',
  session: '40000000-0000-4000-8000-000000000001',
  cashSession: '40000000-0000-4000-8000-000000000002',
  otherSession: '40000000-0000-4000-8000-000000000003',
};
test('tenant foundation database authorization and atomic settings', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
 grant usage on schema auth,private,public to authenticated;
 create table auth.users(id uuid primary key);
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create table public.branches(id uuid primary key,active boolean not null default true);
 create table public.staff_roles(user_id uuid primary key references auth.users,role text,active boolean default true,must_change_password boolean default false);
 insert into auth.users values('${ids.owner}'),('${ids.cashier}'),('${ids.outsider}');
 insert into auth.sessions values('${ids.session}','${ids.owner}',null),('${ids.cashSession}','${ids.cashier}',null),('${ids.otherSession}','${ids.outsider}',null);
 insert into public.branches(id) values('${ids.branch}');
 insert into public.staff_roles(user_id,role) values('${ids.owner}','founder'),('${ids.cashier}','cashier');`);
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203032320_tenant_foundation.sql',
      'utf8',
    ),
  );
  const org = (await db.query('select id from public.organizations')).rows[0]
    .id;
  await db.exec(`insert into public.organizations(id,slug,name,status) values('${ids.org2}','other-cafe','Other cafe','active');
 insert into public.organization_settings(organization_id,display_name) values('${ids.org2}','Other cafe');
 insert into public.branches(id) values('${ids.branch2}');
 insert into public.organization_branches values('${ids.org2}','${ids.branch2}',true);
 insert into public.organization_memberships(organization_id,user_id,role,all_branches) values('${ids.org2}','${ids.outsider}','owner',true);`);
  async function asUser(user, session, fn) {
    await db.exec('reset role');
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [
        user,
        JSON.stringify({
          session_id: session,
          user_metadata: { role: 'owner' },
        }),
      ],
    );
    await db.exec('set role authenticated');
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
    }
  }
  const can = (p, branch = null, orgId = org) =>
    db
      .query('select private.organization_can($1,$2,$3) allowed', [
        orgId,
        p,
        branch,
      ])
      .then((r) => r.rows[0].allowed);
  const save = (orgId, version, patch) =>
    db.query('select * from public.organization_settings_update($1,$2,$3)', [
      orgId,
      version,
      JSON.stringify(patch),
    ]);
  await t.test(
    'bootstrap keeps branch/staff identity and disables incomplete modules',
    async () => {
      assert.equal(
        (
          await db.query(
            'select count(*)::int n from public.organization_branches where organization_id=$1',
            [org],
          )
        ).rows[0].n,
        1,
      );
      assert.equal(
        (
          await db.query(
            'select count(*)::int n from public.feature_entitlements where enabled',
          )
        ).rows[0].n,
        0,
      );
    },
  );
  await t.test(
    'owner only reads own organization, settings, branches and memberships',
    () =>
      asUser(ids.owner, ids.session, async () => {
        for (const table of [
          'organizations',
          'organization_settings',
          'organization_branches',
        ])
          assert.equal(
            (await db.query(`select * from public.${table}`)).rows.length,
            1,
          );
        assert.equal(
          (await db.query('select * from public.organization_memberships')).rows
            .length,
          2,
        );
        assert.equal(await can('settings.manage'), true);
        assert.equal(await can('organization.read', ids.branch2), false);
        assert.equal(await can('organization.read', null, ids.org2), false);
      }),
  );
  await t.test(
    'cashier cannot self-promote, read audit, alter entitlements or invoke owner RPC',
    () =>
      asUser(ids.cashier, ids.cashSession, async () => {
        assert.equal(await can('settings.manage'), false);
        assert.equal(await can('inventory.read'), false);
        assert.equal(
          (await db.query('select * from public.organization_memberships')).rows
            .length,
          1,
        );
        assert.equal(
          (await db.query('select * from public.organization_audit_events'))
            .rows.length,
          0,
        );
        await assert.rejects(
          save(org, 1, { display_name: 'Forged' }),
          /FORBIDDEN/,
        );
        await assert.rejects(
          db.exec("update public.organization_memberships set role='owner'"),
          /permission denied/,
        );
        await assert.rejects(
          db.exec('update public.feature_entitlements set enabled=true'),
          /permission denied/,
        );
      }),
  );
  await t.test(
    'settings update is atomic, audited and rejects stale versions/unknown keys',
    () =>
      asUser(ids.owner, ids.session, async () => {
        const result = await save(org, 1, { display_name: 'Bareeq updated' });
        assert.equal(result.rows[0].version, 2);
        await assert.rejects(
          save(org, 1, { display_name: 'Stale' }),
          /VERSION_CONFLICT/,
        );
        await assert.rejects(
          save(org, 2, { role: 'owner' }),
          /INVALID_SETTINGS/,
        );
        await assert.rejects(
          save(org, 2, { timezone: 'Not/A_Zone' }),
          /INVALID_TIMEZONE/,
        );
        await assert.rejects(
          save(org, 2, { currency: 'USD' }),
          /LEGACY_COMMERCE_CONFIGURATION_LOCKED/,
        );
        await assert.rejects(
          save(org, 2, { primary_color: 'url(evil)' }),
          /check constraint/,
        );
        assert.equal(
          (await db.query('select * from public.organization_audit_events'))
            .rows.length,
          1,
        );
        assert.equal(
          (await db.query('select version from public.organization_settings'))
            .rows[0].version,
          2,
        );
        await assert.rejects(
          save(ids.org2, 1, { display_name: 'Cross tenant' }),
          /FORBIDDEN/,
        );
      }),
  );
  await t.test(
    'cross-tenant branch grants fail even through privileged inserts',
    async () => {
      await assert.rejects(
        db.query('insert into public.membership_branches values($1,$2,$3)', [
          org,
          ids.cashier,
          ids.branch2,
        ]),
        /foreign key/,
      );
    },
  );
  await t.test(
    'branch restrictions are honored without limiting other tenants',
    async () => {
      await db.query(
        'update public.organization_memberships set all_branches=false where user_id=$1',
        [ids.cashier],
      );
      await asUser(ids.cashier, ids.cashSession, async () =>
        assert.equal(await can('organization.read', ids.branch), false),
      );
      await db.query(
        'insert into public.membership_branches values($1,$2,$3)',
        [org, ids.cashier, ids.branch],
      );
      await asUser(ids.cashier, ids.cashSession, async () =>
        assert.equal(await can('organization.read', ids.branch), true),
      );
      await asUser(ids.outsider, ids.otherSession, async () => {
        assert.equal(
          (await db.query('select id from public.organizations')).rows[0].id,
          ids.org2,
        );
        assert.equal(
          await can('organization.read', ids.branch2, ids.org2),
          true,
        );
      });
    },
  );
  await t.test(
    'revoked, expired and mismatched sessions fail closed',
    async () => {
      await asUser(ids.owner, ids.otherSession, async () =>
        assert.equal(await can('settings.manage'), false),
      );
      await asUser(ids.owner, 'not-a-uuid', async () =>
        assert.equal(await can('settings.manage'), false),
      );
      await db.query(
        "update auth.sessions set not_after=now()-interval '1 second' where id=$1",
        [ids.session],
      );
      await asUser(ids.owner, ids.session, async () =>
        assert.equal(await can('settings.manage'), false),
      );
      await db.query('delete from auth.sessions where id=$1', [ids.session]);
      await asUser(ids.owner, ids.session, async () =>
        assert.equal(await can('settings.manage'), false),
      );
    },
  );
  await t.test(
    'legacy staff deactivation blocks newly bootstrapped membership immediately',
    async () => {
      await db.query(
        'update public.staff_roles set active=false where user_id=$1',
        [ids.cashier],
      );
      await asUser(ids.cashier, ids.cashSession, async () =>
        assert.equal(await can('organization.read'), false),
      );
    },
  );
  await t.test('anonymous role has no foundation access', async () => {
    await db.exec('set role anon');
    try {
      await assert.rejects(
        db.exec('select * from public.organizations'),
        /permission denied/,
      );
    } finally {
      await db.exec('reset role');
    }
  });
});
