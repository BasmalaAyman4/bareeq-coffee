import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { ids } from './helpers/inventory-database.mjs';

test('real order RPCs consume saved recipes atomically and exactly once', async (t) => {
  const db = new PGlite({ extensions: { pgcrypto } });
  t.after(() => db.close());
  await db.exec(`create extension pgcrypto; create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; grant usage on schema auth,storage to authenticated,service_role,anon;
  create table auth.users(id uuid primary key); create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
  create table storage.objects(name text,bucket_id text,created_at timestamptz default now());
  create publication supabase_realtime;
  insert into auth.users values('${ids.owner}'),('${ids.cashier}'); insert into auth.sessions(id,user_id) select id,id from auth.users;`);
  const migration = (name) => {
    let sql = fs.readFileSync('supabase/migrations/' + name, 'utf8');
    // Local PostgreSQL has no hosted cron/net extensions; don't schedule any external job.
    if (name === '20261005115658_bareeq_operations.sql')
      sql = sql
        .split(/\r?\n/)
        .filter(
          (line) =>
            !/^create extension if not exists (pg_cron|pg_net)|^select cron\.schedule/.test(
              line,
            ),
        )
        .join('\n');
    return db.exec(sql);
  };
  for (const name of [
    '20261005115131_bareeq_core.sql',
    '20261005115658_bareeq_operations.sql',
    '20261005120635_staff_session_access.sql',
    '20261005162000_counter_card_payments.sql',
    '20261006113011_product_archive.sql',
    '20261006150000_bilingual_catalog.sql',
    '20261007104634_delivery_fee_and_address.sql',
    '20261008092009_daily_collections_report.sql',
    '20261008132110_restore_counter_card_checkout.sql',
  ])
    await migration(name);
  await db.exec(`insert into public.staff_roles(user_id,role,user_code,must_change_password) values('${ids.owner}','founder','10',false),('${ids.cashier}','cashier','00',false);
  insert into public.branches(id,name,instapay_details) values('${ids.branch}','Test branch','test transfer'),('${ids.branch2}','Other branch','test transfer');
  insert into public.categories(id,name) values('coffee','Coffee');
  insert into public.products(id,slug,name,category_id,price_minor) values('latte','latte','Latte','coffee',10000),('missing','missing','Missing recipe','coffee',2000),('untracked','untracked','Untracked','coffee',1000),('shortage','shortage','Shortage','coffee',1000);`);
  for (const name of [
    '20261203032320_tenant_foundation.sql',
    '20261203033043_confirmed_collections_only.sql',
    '20261203034220_inventory_procurement.sql',
    '20261203034844_inventory_queries.sql',
    '20261203185920_enable_bareeq_inventory.sql',
    '20261203190859_management_modules.sql',
    '20261203191041_management_queries.sql',
    '20261204120000_management_dashboard_completion.sql',
    '20261204124328_stock_entry_units.sql',
    '20261204173909_order_inventory_consumption.sql',
  ])
    await migration(name);
  await db.exec(
    'grant usage on schema public,private to service_role; grant all on all tables in schema public,private to service_role; grant all on all sequences in schema public,private to service_role;',
  );
  const org = (
    await db.query('select organization_id from private.legacy_organization')
  ).rows[0].organization_id;
  async function asRole(role, user, fn) {
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [user ?? '', JSON.stringify(user ? { session_id: user } : {})],
    );
    await db.exec('set role ' + role);
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
    }
  }
  const rpc = async (name, params) =>
    (
      await db.query(
        `select public.${name}(${params.map((_, i) => '$' + (i + 1)).join(',')}) result`,
        params,
      )
    ).rows[0].result;
  const cmd = (action, p) =>
    asRole('authenticated', ids.owner, () =>
      rpc('inventory_command', [
        org,
        action,
        crypto.randomUUID(),
        JSON.stringify(p),
      ]),
    );
  const recipe = (
    product,
    ingredients,
    tracked = true,
    version = 0,
    options = {},
  ) =>
    asRole('authenticated', ids.owner, () =>
      rpc('management_command', [
        org,
        'recipe.save',
        crypto.randomUUID(),
        JSON.stringify({
          product_id: product,
          version,
          tracked,
          ingredients,
          ...options,
        }),
      ]),
    );
  const beans = await cmd('item.save', {
      sku: 'beans',
      name: 'Beans',
      base_unit: 'g',
    }),
    milk = await cmd('item.save', {
      sku: 'milk',
      name: 'Milk',
      base_unit: 'ml',
    });
  await cmd('opening', {
    branch_id: ids.branch,
    item_id: beans.id,
    quantity: '12000',
    unit_cost_minor: '2',
    reason: 'Opening',
  });
  await recipe('latte', [{ item_id: beans.id, quantity: '18.5' }]);
  await recipe('shortage', [
    { item_id: beans.id, quantity: '18.5' },
    { item_id: milk.id, quantity: '200' },
  ]);
  await recipe('untracked', [], false);
  const balance = async () =>
    Number(
      (
        await db.query(
          'select quantity from public.stock_balances where item_id=$1 and branch_id=$2',
          [beans.id, ids.branch],
        )
      ).rows[0].quantity,
    );
  const orders = async () =>
    Number((await db.query('select count(*) n from public.orders')).rows[0].n);
  const create = async ({
    product = 'latte',
    quantity = 2,
    source = 'cashier',
    fulfillment = 'counter',
    payment = 'cash',
    key = crypto.randomUUID(),
    branch = ids.branch,
    variant = null,
    modifiers = [],
    orderItems,
  } = {}) =>
    asRole('service_role', null, async () => {
      const p = {
        branch_id: branch,
        source,
        fulfillment,
        payment_method: payment,
        customer_name: 'Test customer',
        phone: '01012345678',
        items: orderItems ?? [
          {
            product_id: product,
            variant_id: variant,
            modifier_ids: modifiers,
            quantity,
          },
        ],
      };
      const q = await rpc('bareeq_quote', [JSON.stringify(p)]);
      return rpc('bareeq_create', [
        JSON.stringify({ ...p, quote_hash: q.quote_hash }),
        key,
        'test-hash',
        source === 'cashier' ? ids.cashier : null,
        source === 'cashier' ? ids.cashier : null,
      ]);
    });
  const transition = (id, next, user = ids.cashier, reason = '') =>
    asRole('service_role', null, () =>
      rpc('bareeq_transition', [id, next, user, user, reason]),
    );
  const costs = async (id) =>
    (
      await db.query(
        'select * from public.order_inventory_costs where order_id=$1',
        [id],
      )
    ).rows[0];
  await t.test(
    'direct paid counter sale deducts 37 g and records cost and order reference',
    async () => {
      const key = crypto.randomUUID(),
        o = await create({ key });
      assert.equal(o.status, 'completed');
      assert.equal(await balance(), 11963);
      const m = (
        await db.query(
          'select * from public.stock_movements where order_id=$1',
          [o.id],
        )
      ).rows[0];
      assert.equal(m.kind, 'order_consumption');
      assert.equal(Number(m.quantity_change), -37);
      assert.equal(Number(m.value_change_minor), -74);
      assert.equal(Number((await costs(o.id)).cost_minor), 74);
      assert.equal((await create({ key })).id, o.id);
      assert.equal(await balance(), 11963);
      const read = await asRole('authenticated', ids.owner, () =>
        rpc('inventory_read', [
          org,
          ids.branch,
          'movements',
          1,
          'Order #' + o.number,
          null,
          'order_consumption',
        ]),
      );
      assert.equal(read.total, 1);
      assert.equal(Number(read.net_value_minor), -74);
      assert.equal(Number(read.rows[0].order_number), Number(o.number));
      await assert.rejects(
        asRole('authenticated', ids.cashier, () =>
          rpc('inventory_read', [
            org,
            ids.branch,
            'movements',
            1,
            '',
            null,
            'order_consumption',
          ]),
        ),
        /FORBIDDEN/,
      );
    },
  );
  await t.test(
    'shortages and missing recipes roll back order, payment and all stock changes',
    async () => {
      const n = await orders(),
        before = await balance();
      await assert.rejects(
        create({ product: 'shortage' }),
        /INSUFFICIENT_STOCK/,
      );
      await assert.rejects(create({ product: 'missing' }), /RECIPE_MISSING/);
      assert.equal(await orders(), n);
      assert.equal(await balance(), before);
      const untracked = await create({ product: 'untracked' });
      assert.equal(Number((await costs(untracked.id)).cost_minor), 0);
      assert.equal(await balance(), before);
      await assert.rejects(
        create({ branch: ids.branch2 }),
        /INSUFFICIENT_STOCK/,
      );
    },
  );
  await t.test(
    'website plan is frozen, preparation deducts once, completion does not repeat',
    async () => {
      const before = await balance(),
        o = await create({ source: 'web', fulfillment: 'takeaway' });
      assert.equal(o.status, 'new');
      assert.equal(await balance(), before);
      await recipe('latte', [{ item_id: beans.id, quantity: '20' }], true, 1);
      await transition(o.id, 'accepted');
      await transition(o.id, 'preparing');
      assert.equal(await balance(), before - 37);
      await transition(o.id, 'preparing');
      await transition(o.id, 'ready');
      await transition(o.id, 'completed');
      assert.equal(await balance(), before - 37);
      assert.equal(Number((await costs(o.id)).cost_minor), 74);
    },
  );
  await t.test(
    'pending InstaPay never consumes until verified and prepared; cancellation retains used stock',
    async () => {
      const before = await balance(),
        o = await create({
          source: 'web',
          fulfillment: 'dine_in',
          payment: 'instapay',
        });
      assert.equal(o.status, 'awaiting_receipt');
      assert.equal(await balance(), before);
      await assert.rejects(
        transition(o.id, 'accepted'),
        /PAYMENT_NOT_VERIFIED/,
      );
      await asRole('service_role', null, () =>
        rpc('bareeq_receipt', [o.id, 'test-hash', 'test-receipt.png']),
      );
      await transition(o.id, 'new', ids.owner);
      assert.equal(await balance(), before);
      await transition(o.id, 'accepted');
      await transition(o.id, 'preparing');
      assert.equal(await balance(), before - 40);
      await transition(o.id, 'cancelled', ids.cashier, 'Prepared already');
      assert.equal(await balance(), before - 40);
      const next = await create({ source: 'web', fulfillment: 'takeaway' });
      await transition(next.id, 'cancelled', ids.cashier, 'Before prep');
      assert.equal(await balance(), before - 40);
      assert.equal(await costs(next.id), undefined);
    },
  );
  await t.test(
    'variant and fulfillment-specific recipe, additive modifier and replacement are respected',
    async () => {
      const variant = crypto.randomUUID(),
        modifier = crypto.randomUUID();
      await db.query(
        "insert into public.products(id,slug,name,category_id,price_minor) values('special','special','Special','coffee',1000)",
      );
      await db.query(
        "insert into public.variants(id,product_id,name,price_minor) values($1,'special','Large',2000)",
        [variant],
      );
      await db.query(
        "insert into public.modifiers(id,name,price_minor) values($1,'Extra',100)",
        [modifier],
      );
      await db.query(
        "insert into public.product_modifiers values('special',$1)",
        [modifier],
      );
      await cmd('opening', {
        branch_id: ids.branch,
        item_id: milk.id,
        quantity: '1000',
        unit_cost_minor: '4',
        reason: 'Opening',
      });
      await recipe('special', [{ item_id: beans.id, quantity: '5' }]);
      await recipe(
        'special',
        [{ item_id: beans.id, quantity: '10' }],
        true,
        0,
        { variant_id: variant, fulfillment: 'collection' },
      );
      await recipe(
        'special',
        [{ item_id: beans.id, quantity: '30' }],
        true,
        0,
        { variant_id: variant, fulfillment: 'counter' },
      );
      await recipe(
        'special',
        [
          { item_id: milk.id, quantity: '15', replaces_item_id: beans.id },
          { item_id: beans.id, quantity: '2' },
        ],
        true,
        0,
        {
          variant_id: variant,
          modifier_id: modifier,
          fulfillment: 'collection',
        },
      );
      const before = await balance(),
        o = await create({
          product: 'special',
          variant,
          modifiers: [modifier],
          fulfillment: 'takeaway',
        });
      assert.equal(o.fulfillment, 'takeaway');
      assert.equal(await balance(), before - 4);
      assert.equal(Number((await costs(o.id)).cost_minor), 128);
      assert.equal(
        Number(
          (
            await db.query(
              'select sum(quantity_change) n from public.stock_movements where order_id=$1 and item_id=$2',
              [o.id, milk.id],
            )
          ).rows[0].n,
        ),
        -30,
      );
    },
  );
  await t.test(
    'shared ingredient across multiple lines has one movement and exact per-line costs',
    async () => {
      const before = await balance();
      const o = await create({
        orderItems: [
          {
            product_id: 'latte',
            variant_id: null,
            modifier_ids: [],
            quantity: 1,
          },
          {
            product_id: 'latte',
            variant_id: null,
            modifier_ids: [],
            quantity: 2,
          },
        ],
      });
      assert.equal(await balance(), before - 60);
      const movements = (
        await db.query(
          'select quantity_change,value_change_minor from public.stock_movements where order_id=$1',
          [o.id],
        )
      ).rows;
      assert.equal(movements.length, 1);
      assert.equal(Number(movements[0].quantity_change), -60);
      const cost = await costs(o.id);
      assert.equal(Number(cost.cost_minor), 120);
      assert.equal(cost.line_costs.length, 2);
      assert.equal(
        cost.line_costs.reduce((sum, r) => sum + Number(r.cost_minor), 0),
        120,
      );
    },
  );
  await t.test(
    'report records exact actual ingredient costs, cashier cannot read costs',
    async () => {
      const day = (
        await db.query(
          "select (now() at time zone 'Africa/Cairo')::date::text as report_day",
        )
      ).rows[0].report_day;
      const report = await asRole('service_role', null, () =>
        rpc('bareeq_report', [day, ids.branch, ids.owner, ids.owner]),
      );
      const sum = (
        await db.query(
          'select sum(cost_minor) n from public.order_inventory_costs where branch_id=$1',
          [ids.branch],
        )
      ).rows[0].n;
      assert.equal(Number(report.inventory_consumption_minor), Number(sum));
      const read = await asRole('authenticated', ids.cashier, () =>
        db.query('select count(*) n from public.order_inventory_costs'),
      );
      assert.equal(Number(read.rows[0].n), 0);
      await assert.rejects(
        asRole('authenticated', ids.cashier, () =>
          db.query(
            "insert into public.order_events(order_id,event,new_state) select id,'created','completed' from public.orders limit 1",
          ),
        ),
      );
    },
  );
  const cashReady = await create({
    source: 'web',
    fulfillment: 'takeaway',
    payment: 'cash',
  });
  const futureInstapay = await create({
    source: 'web',
    fulfillment: 'takeaway',
    payment: 'instapay',
  });
  await transition(cashReady.id, 'accepted');
  await transition(cashReady.id, 'preparing');
  await transition(cashReady.id, 'ready');
  // Reproduce a legacy pending transfer created before website checkout was paused.
  const legacyPending = await create({
    source: 'web',
    fulfillment: 'takeaway',
    payment: 'instapay',
    product: 'shortage',
    quantity: 6,
  });
  await asRole('service_role', null, () =>
    rpc('bareeq_receipt', [
      legacyPending.id,
      'test-hash',
      'legacy-receipt.png',
    ]),
  );
  await migration('20261204175908_numeric_piece_validation.sql');
  await migration('20261204181908_counter_inventory_availability.sql');
  await migration('20261204182749_suspend_public_payment_details.sql');
  await migration('20261204184409_branch_delivery_management.sql');
  await t.test(
    'branch and delivery configuration are scoped, versioned and preserve existing branches',
    async () => {
      const save = (kind, p, user = ids.owner) =>
        asRole('authenticated', user, () =>
          rpc('operations_save', [org, kind, JSON.stringify(p)]),
        );
      const read = () =>
        asRole('authenticated', ids.owner, () =>
          rpc('operations_config', [org]),
        );
      const before = await read();
      assert.ok(before.branches.some((b) => b.branch_id === ids.branch));
      const branch = await save('branch', {
        name_en: 'New branch',
        name_ar: 'فرع جديد',
        code: 'NEW-1',
        active: true,
        delivery_enabled: true,
      });
      await assert.rejects(
        save('branch', {
          name_en: 'Duplicate',
          name_ar: 'مكرر',
          code: 'NEW-1',
        }),
        /unique constraint/,
      );
      await assert.rejects(
        save(
          'branch',
          { name_en: 'Forbidden', name_ar: 'ممنوع', code: 'BAD' },
          ids.cashier,
        ),
        /FORBIDDEN/,
      );
      const row = (await read()).branches.find((b) => b.branch_id === branch);
      await save('branch', { ...row, id: branch, active: false });
      assert.equal(
        (await read()).branches.find((b) => b.branch_id === branch).active,
        false,
      );
      await assert.rejects(
        save('branch', { ...row, id: branch, active: true }),
        /STALE_CONFIGURATION/,
      );
      const governorate = await save('governorate', {
        name_en: 'Test governorate',
        name_ar: 'محافظة تجريبية',
      });
      const zone = await save('zone', {
        name_en: 'Test zone',
        name_ar: 'منطقة تجريبية',
        governorate_id: governorate,
        branch_ids: [ids.branch, branch],
        fee_minor: 2500,
      });
      assert.equal(
        Number((await read()).zones.find((z) => z.id === zone).fee_minor),
        2500,
      );
      await assert.rejects(
        save('zone', {
          name_en: 'Test zone',
          name_ar: 'مكرر',
          governorate_id: governorate,
          branch_ids: [ids.branch],
          fee_minor: 2500,
        }),
        /unique constraint/,
      );
      await assert.rejects(
        save('zone', {
          name_en: 'Invalid',
          name_ar: 'غير صالح',
          governorate_id: governorate,
          branch_ids: [crypto.randomUUID()],
          fee_minor: 2500,
        }),
        /foreign key constraint/,
      );
      await assert.rejects(
        asRole('anon', null, () => rpc('operations_config', [org])),
        /permission denied/,
      );
    },
  );
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.branches where nullif(trim(instapay_details),'') is not null",
        )
      ).rows[0].n,
    ),
    0,
  );
  assert.equal(
    Number(
      (
        await db.query(
          'select count(*) n from private.suspended_checkout_payment_details',
        )
      ).rows[0].n,
    ),
    2,
  );
  await assert.rejects(
    asRole('authenticated', ids.cashier, () =>
      db.query('select * from private.suspended_checkout_payment_details'),
    ),
    /permission denied/,
  );
  const preview = (items = null, branch = ids.branch, user = ids.cashier) =>
    asRole('authenticated', user, () =>
      rpc('counter_inventory_status', [
        branch,
        items === null ? null : JSON.stringify(items),
      ]),
    );
  const line = (product_id, quantity = 1) => ({
    product_id,
    quantity,
    variant_id: null,
    modifier_ids: [],
  });
  await t.test(
    'staff catalog, aggregate shortages and public pause',
    async () => {
      const catalog = await preview();
      assert.equal(
        catalog.find((p) => p.product_id === 'latte').available,
        true,
      );
      assert.equal(
        catalog.find((p) => p.product_id === 'missing').issue,
        'RECIPE_MISSING',
      );
      const result = await preview([line('shortage', 3), line('shortage', 3)]);
      assert.equal(result.available, false);
      assert.equal(
        Number(result.shortages.find((s) => s.item_id === milk.id).required),
        1200,
      );
      assert.equal(
        Number(result.shortages.find((s) => s.item_id === milk.id).available),
        970,
      );
      await assert.rejects(
        asRole('anon', null, () =>
          rpc('counter_inventory_status', [ids.branch, null]),
        ),
        /permission denied/,
      );
      await assert.rejects(preview(null, crypto.randomUUID()), /FORBIDDEN/);
      const before = await orders();
      for (const payment of ['cash', 'instapay'])
        await assert.rejects(
          create({ source: 'web', fulfillment: 'takeaway', payment }),
          /ONLINE_CHECKOUT_PAUSED/,
        );
      for (const payment_method of ['cash', 'instapay']) {
        await assert.rejects(
          asRole('service_role', null, () =>
            rpc('bareeq_create', [
              JSON.stringify({
                branch_id: ids.branch,
                source: 'web',
                fulfillment: 'takeaway',
                payment_method,
                quote_hash: 'stale',
                items: [line('latte')],
              }),
              crypto.randomUUID(),
              'test-hash',
              null,
              null,
            ]),
          ),
          /ONLINE_CHECKOUT_PAUSED/,
        );
      }
      await assert.rejects(
        transition(legacyPending.id, 'new', ids.owner),
        /INSUFFICIENT_STOCK/,
      );
      assert.equal(
        (
          await db.query(
            'select status from public.payments where order_id=$1',
            [legacyPending.id],
          )
        ).rows[0].status,
        'pending',
      );
      assert.equal(await costs(legacyPending.id), undefined);
      assert.equal(await orders(), before);
      const counts = async () =>
        (
          await db.query(
            'select (select count(*) from public.orders) orders,(select count(*) from public.payments) payments,(select count(*) from public.stock_movements) movements,(select count(*) from public.order_inventory_costs) costs',
          )
        ).rows[0];
      const snapshot = await counts();
      await assert.rejects(
        create({ orderItems: [line('shortage', 3), line('shortage', 3)] }),
        (e) =>
          e.message.includes('INSUFFICIENT_STOCK') &&
          JSON.parse(e.detail).some(
            (s) => s.item_id === milk.id && Number(s.required) === 1200,
          ),
      );
      assert.deepEqual(await counts(), snapshot);
      const beforeBalance = await balance();
      const completed = await create({ quantity: 2 });
      assert.equal(await balance(), beforeBalance - 40);
      assert.equal(Number((await costs(completed.id)).cost_minor), 80);
      const newMovement = (
        await db.query(
          "select quantity_change,value_change_minor from public.stock_movements where order_id=$1 and kind='order_consumption'",
          [completed.id],
        )
      ).rows[0];
      assert.equal(Number(newMovement.quantity_change), -40);
      assert.equal(Number(newMovement.value_change_minor), -80);
      assert.equal(
        (
          await db.query(
            'select status from public.payments where order_id=$1',
            [completed.id],
          )
        ).rows[0].status,
        'collected',
      );
      const day = (
        await db.query(
          "select (now() at time zone 'Africa/Cairo')::date::text as day",
        )
      ).rows[0].day;
      const report = await asRole('service_role', null, () =>
        rpc('bareeq_report', [day, ids.branch, ids.owner, ids.owner]),
      );
      const costSum = (
        await db.query(
          'select sum(cost_minor) n from public.order_inventory_costs where branch_id=$1',
          [ids.branch],
        )
      ).rows[0].n;
      assert.equal(Number(report.inventory_consumption_minor), Number(costSum));
      // Competing requests for the final available milk: only one can commit.
      const stock = (
        await db.query(
          'select quantity,value_minor from public.stock_balances where item_id=$1 and branch_id=$2',
          [milk.id, ids.branch],
        )
      ).rows[0];
      await asRole('authenticated', ids.owner, () =>
        rpc('stock_entry', [
          org,
          'adjustment',
          crypto.randomUUID(),
          JSON.stringify({
            branch_id: ids.branch,
            item_id: milk.id,
            quantity: '200',
            unit_id: 'ml',
            reason: 'Count',
            confirmed: true,
            expected_quantity: String(stock.quantity),
            expected_value_minor: String(stock.value_minor),
          }),
        ]),
      );
      const p = {
        branch_id: ids.branch,
        source: 'cashier',
        fulfillment: 'counter',
        payment_method: 'cash',
        items: [line('shortage')],
      };
      await asRole('service_role', null, async () => {
        const q = await rpc('bareeq_quote', [JSON.stringify(p)]);
        const attempts = await Promise.allSettled(
          [1, 2].map(() =>
            rpc('bareeq_create', [
              JSON.stringify({ ...p, quote_hash: q.quote_hash }),
              crypto.randomUUID(),
              'test-hash',
              ids.cashier,
              ids.cashier,
            ]),
          ),
        );
        assert.equal(
          attempts.filter((x) => x.status === 'fulfilled').length,
          1,
        );
        assert.equal(attempts.filter((x) => x.status === 'rejected').length, 1);
      });
      assert.equal(
        Number(
          (
            await db.query(
              'select quantity from public.stock_balances where item_id=$1 and branch_id=$2',
              [milk.id, ids.branch],
            )
          ).rows[0].quantity,
        ),
        0,
      );
    },
  );
  await migration('20261204185020_retire_legacy_payments_and_scope_orders.sql');
  await t.test(
    'retired prepayment actions leave historical payment unchanged',
    async () => {
      await assert.rejects(
        transition(legacyPending.id, 'new', ids.owner),
        /PREPAYMENT_RETIRED/,
      );
      await assert.rejects(
        asRole('service_role', null, () =>
          rpc('bareeq_receipt', [legacyPending.id, 'test-hash', 'new.png']),
        ),
        /PREPAYMENT_RETIRED/,
      );
      assert.equal(
        (
          await db.query(
            'select status from public.payments where order_id=$1',
            [legacyPending.id],
          )
        ).rows[0].status,
        'pending',
      );
      assert.ok(
        (
          await asRole('authenticated', ids.owner, () =>
            db.query('select id from public.orders'),
          )
        ).rows.length > 0,
      );
    },
  );
  await migration('20261204185452_explicit_payment_collection.sql');
  await t.test(
    'online cash collection is explicit and idempotent',
    async () => {
      await assert.rejects(
        transition(cashReady.id, 'completed'),
        /PAYMENT_NOT_COLLECTED/,
      );
      const collect = () =>
        asRole('service_role', null, () =>
          rpc('bareeq_collect_payment', [
            cashReady.id,
            'test ref',
            ids.cashier,
            ids.cashier,
          ]),
        );
      const payment = await collect();
      assert.equal(payment.status, 'collected');
      const repeat = await collect();
      assert.equal(repeat.verified_at, payment.verified_at);
      await transition(cashReady.id, 'completed');
      assert.equal(
        (
          await db.query(
            'select status from public.payments where order_id=$1',
            [cashReady.id],
          )
        ).rows[0].status,
        'collected',
      );
      assert.equal(
        Number(
          (
            await db.query(
              "select count(*) n from public.order_events where order_id=$1 and event='payment_collected'",
              [cashReady.id],
            )
          ).rows[0].n,
        ),
        1,
      );
    },
  );
  await migration('20261204185656_delivery_order_readiness.sql');
  await t.test(
    'delivery payment lifecycle supports unpaid InstaPay and stock consumption at preparation',
    async () => {
      // Isolated fixture representing a future checkout-created order; the
      // production public create endpoint remains paused.
      await db.query(
        "update public.orders set status='new',payment_collection_mode='on_delivery' where id=$1",
        [futureInstapay.id],
      );
      await db.query(
        "update public.payments set status='unpaid' where order_id=$1",
        [futureInstapay.id],
      );
      assert.equal(
        (
          await asRole('authenticated', ids.cashier, () =>
            db.query('select id from public.orders where id=$1', [
              futureInstapay.id,
            ]),
          )
        ).rows.length,
        1,
      );
      await transition(futureInstapay.id, 'accepted');
      const before = await balance();
      await transition(futureInstapay.id, 'preparing');
      assert.ok((await balance()) < before);
      await transition(futureInstapay.id, 'ready');
      await assert.rejects(
        transition(futureInstapay.id, 'completed'),
        /PAYMENT_NOT_COLLECTED/,
      );
      await asRole('service_role', null, () =>
        rpc('bareeq_collect_payment', [
          futureInstapay.id,
          'transfer-ref',
          ids.cashier,
          ids.cashier,
        ]),
      );
      await transition(futureInstapay.id, 'completed');
      assert.equal(
        (
          await db.query(
            'select status from public.payments where order_id=$1',
            [futureInstapay.id],
          )
        ).rows[0].status,
        'collected',
      );
    },
  );
  await t.test(
    'authoritative delivery fee checks serving branch and active settings',
    async () => {
      const config = await asRole('authenticated', ids.owner, () =>
        rpc('operations_config', [org]),
      );
      const zone = config.zones.find((z) => z.name_en === 'Test zone'),
        branch = config.branches.find((b) => b.branch_id === ids.branch);
      await assert.rejects(
        db.query('select private.delivery_zone_quote($1,$2,$3)', [
          zone.id,
          ids.branch,
          10000,
        ]),
        /DELIVERY_ZONE_UNAVAILABLE/,
      );
      await asRole('authenticated', ids.owner, () =>
        rpc('operations_save', [
          org,
          'branch',
          JSON.stringify({ ...branch, id: ids.branch, delivery_enabled: true }),
        ]),
      );
      const quote = (
        await db.query('select private.delivery_zone_quote($1,$2,$3) result', [
          zone.id,
          ids.branch,
          10000,
        ])
      ).rows[0].result;
      assert.equal(Number(quote.fee_minor), 2500);
    },
  );
  await migration('20261204185857_employee_branch_access_management.sql');
  await t.test(
    'owner manages employee branch access, stale updates and deactivation',
    async () => {
      const read = () =>
        asRole('authenticated', ids.owner, () =>
          rpc('employee_access_read', [org, ids.cashier]),
        );
      const save = (version, active, all, branches, user = ids.owner) =>
        asRole('authenticated', user, () =>
          rpc('employee_access_save', [
            org,
            ids.cashier,
            version,
            active,
            all,
            branches,
          ]),
        );
      const initial = await read();
      await save(initial.version, true, false, [ids.branch]);
      const scoped = await read();
      assert.deepEqual(scoped.branch_ids, [ids.branch]);
      assert.equal(scoped.all_branches, false);
      await assert.rejects(
        save(initial.version, true, true, []),
        /STALE_CONFIGURATION/,
      );
      await assert.rejects(
        save(scoped.version, true, false, []),
        /INVALID_BRANCH_ASSIGNMENT/,
      );
      await assert.rejects(
        save(scoped.version, true, false, [crypto.randomUUID()]),
        /INVALID_BRANCH_ASSIGNMENT/,
      );
      await assert.rejects(
        save(scoped.version, true, true, [], ids.cashier),
        /FORBIDDEN/,
      );
      await assert.rejects(
        asRole('authenticated', ids.owner, () =>
          rpc('employee_access_save', [org, ids.owner, 1, false, false, []]),
        ),
        /FORBIDDEN/,
      );
      await save(scoped.version, false, false, [ids.branch]);
      assert.equal((await read()).active, false);
      assert.equal(
        Number(
          (
            await db.query(
              'select count(*) n from auth.sessions where user_id=$1',
              [ids.cashier],
            )
          ).rows[0].n,
        ),
        0,
      );
      assert.equal(
        (
          await db.query(
            'select active from public.staff_roles where user_id=$1',
            [ids.cashier],
          )
        ).rows[0].active,
        false,
      );
    },
  );
  await db.exec('alter table auth.users add column email text');
  await db.query('update auth.users set email=$2 where id=$1', [
    ids.owner,
    'existing-founder@example.invalid',
  ]);
  await migration('20261204223933_cashier_employee_provisioning.sql');
  await t.test(
    'cashier provisioning is owner-scoped and requires a first password change',
    async () => {
      const employee = crypto.randomUUID(),
        email = 'new-staff@example.invalid';
      await db.query('insert into auth.users(id,email) values($1,$2)', [
        employee,
        email,
      ]);
      const params = [
        org,
        ids.owner,
        ids.owner,
        '123456',
        'Example cashier',
        '01000000000',
        'contact@example.invalid',
        false,
        [ids.branch],
      ];
      const validate = (args = params) =>
        asRole('service_role', null, () =>
          rpc('bareeq_employee_validate', args),
        );
      await validate();
      await assert.rejects(
        validate([org, ids.cashier, ids.cashier, ...params.slice(3)]),
        /FORBIDDEN/,
      );
      await assert.rejects(
        validate([...params.slice(0, -1), [crypto.randomUUID()]]),
        /INVALID_BRANCH_ASSIGNMENT/,
      );
      await asRole('service_role', null, () =>
        rpc('bareeq_employee_provision', [
          ...params.slice(0, 3),
          employee,
          ...params.slice(3),
        ]),
      );
      await assert.rejects(validate(), /EMPLOYEE_CODE_EXISTS/);
      assert.equal(
        await asRole('service_role', null, () =>
          rpc('bareeq_staff_login_email', ['123456']),
        ),
        email,
      );
      assert.equal(
        await asRole('service_role', null, () =>
          rpc('bareeq_staff_login_email', ['10']),
        ),
        'existing-founder@example.invalid',
      );
      await db.query('insert into auth.sessions(id,user_id) values($1,$1)', [
        employee,
      ]);
      assert.equal(
        await asRole('service_role', null, () =>
          rpc('bareeq_staff', [employee, employee]),
        ),
        null,
      );
      await asRole('service_role', null, () =>
        rpc('bareeq_password_done', [employee, false]),
      );
      const member = (
        await db.query(
          'select role,must_change_password,full_name from public.organization_memberships where organization_id=$1 and user_id=$2',
          [org, employee],
        )
      ).rows[0];
      assert.equal(member.role, 'cashier');
      assert.equal(member.must_change_password, false);
      assert.equal(member.full_name, 'Example cashier');
      assert.equal(
        Number(
          (
            await db.query(
              'select count(*) n from auth.sessions where user_id=$1',
              [employee],
            )
          ).rows[0].n,
        ),
        0,
      );
      await assert.rejects(
        asRole('service_role', null, () =>
          rpc('bareeq_employee_reset_authorize', [
            org,
            ids.owner,
            ids.owner,
            ids.owner,
          ]),
        ),
        /FORBIDDEN/,
      );
    },
  );
  await migration('20261204224455_scoped_financial_report.sql');
  await t.test(
    'reports separate booked orders from collections and enforce branch scope',
    async () => {
      const day = (
        await db.query(
          "select (now() at time zone 'Africa/Cairo')::date::text as report_day",
        )
      ).rows[0].report_day;
      const report = await asRole('service_role', null, () =>
        rpc('bareeq_report', [day, ids.branch, ids.owner, ids.owner]),
      );
      const actual = (
        await db.query(
          "select count(*) filter(where status='completed') completed,coalesce(sum(total_minor) filter(where status not in ('cancelled','payment_rejected','awaiting_receipt','awaiting_payment_verification')),0) booked from public.orders where branch_id=$1",
          [ids.branch],
        )
      ).rows[0];
      assert.equal(Number(report.completed_count), Number(actual.completed));
      assert.equal(Number(report.revenue_minor), Number(actual.booked));
      const options = await asRole('authenticated', ids.owner, () =>
        rpc('report_branch_options', []),
      );
      assert.ok(options.some((b) => b.id === ids.branch));
      assert.ok(options.some((b) => !b.active));
      await assert.rejects(
        asRole('service_role', null, () =>
          rpc('bareeq_report', [
            day,
            crypto.randomUUID(),
            ids.owner,
            ids.owner,
          ]),
        ),
        /FORBIDDEN/,
      );
    },
  );
  await migration('20261204233204_stock_count_ledger_ux.sql');
  await t.test(
    'monthly scheduler creates one draft per eligible branch without inventory mutations',
    async () => {
      const before = (
        await db.query('select count(*) n from public.stock_movements')
      ).rows[0].n;
      const next = (
        await db.query(
          "select (date_trunc('month',now())+interval '1 month 1 day')::timestamptz as due",
        )
      ).rows[0].due;
      const run = async () =>
        Number(
          (
            await db.query('select private.create_monthly_stock_counts($1) n', [
              next,
            ])
          ).rows[0].n,
        );
      assert.ok((await run()) > 0);
      assert.equal(await run(), 0);
      assert.equal(
        (await db.query('select count(*) n from public.stock_movements'))
          .rows[0].n,
        before,
      );
      const result = await asRole('authenticated', ids.owner, () =>
        rpc('management_read', [org, ids.branch, 'counts', 1, '', null, 'all']),
      );
      assert.ok(result.summary.scheduled_pending > 0);
    },
  );
  await t.test(
    'partial count and historical ledger metadata remain scoped',
    async () => {
      const manage = (action, payload) =>
        asRole('authenticated', ids.owner, () =>
          rpc('management_command', [
            org,
            action,
            crypto.randomUUID(),
            JSON.stringify(payload),
          ]),
        );
      const old = await db.query(
        'select count(*) n from public.stock_movements where balance_before is null',
      );
      const count = await manage('count.create', {
        branch_id: ids.branch,
        mode: 'partial',
        item_ids: [beans.id],
        notes: '',
      });
      const read = () =>
        asRole('authenticated', ids.owner, () =>
          rpc('management_read', [
            org,
            ids.branch,
            'count',
            1,
            '',
            count.id,
            '',
          ]),
        );
      assert.equal((await read()).summary.item_count, 1);
      await assert.rejects(manage('count.submit', { id: count.id }));
      await manage('count.measure', {
        id: count.id,
        item_id: beans.id,
        quantity: '18.5',
      });
      assert.equal((await read()).summary.counted_count, 1);
      await manage('count.submit', { id: count.id });
      await manage('count.approve', { id: count.id });
      await assert.rejects(manage('count.approve', { id: count.id }));
      const ledger = await asRole('authenticated', ids.owner, () =>
        rpc('stock_movements_read', [
          org,
          ids.branch,
          1,
          'SC-' + count.id.slice(0, 6).toUpperCase(),
          beans.id,
          'adjustment',
        ]),
      );
      assert.equal(ledger.total, 1);
      assert.equal(
        Number(ledger.rows[0].balance_after),
        Number(ledger.rows[0].balance_before) +
          Number(ledger.rows[0].quantity_change),
      );
      assert.equal(
        (
          await db.query(
            'select count(*) n from public.stock_movements where balance_before is null',
          )
        ).rows[0].n,
        old.rows[0].n,
      );
    },
  );
});
