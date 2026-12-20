import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { ids } from './helpers/inventory-database.mjs';
import { decodeReceiptQr } from './helpers/receipt-qr.mjs';
import { localBareeqEdge } from './helpers/bareeq-edge.mjs';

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
    actor = ids.cashier,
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
        source === 'cashier' ? actor : null,
        source === 'cashier' ? actor : null,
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
  await migration('20261209140648_inventory_item_opening.sql');
  await migration('20261209141654_inventory_edit_opening.sql');
  await migration('20261209153853_supplier_packages.sql');
  await migration('20261209200534_direct_purchases.sql');
  await migration('20261210141501_menu_product_recipes.sql');
  await migration('20261210144751_digital_buzzer.sql');
  await migration('20261210174000_branded_order_push.sql');
  await migration('20261212190000_buzzer_track_number.sql');
  await t.test(
    'paid counter buzzer tracks preparation independently and claims push once',
    async () => {
      const service = (name, args) =>
        asRole('service_role', null, () => rpc(name, args));
      const ledger = async (id) =>
        (
          await db.query(
            'select (select count(*) from public.payments where order_id=$1) payments, (select sum(quantity_change) from public.stock_movements where order_id=$1) quantity, (select preparation_status from public.orders where id=$1) preparation',
            [id],
          )
        ).rows[0];
      const before = await balance();
      const key = crypto.randomUUID();
      const countBeforeFailure = await orders();
      await assert.rejects(
        create({
          product: 'missing',
          fulfillment: 'dine_in',
          actor: ids.owner,
        }),
        /RECIPE_MISSING/,
      );
      assert.equal(await orders(), countBeforeFailure);
      assert.equal(
        (await db.query('select count(*) n from private.digital_buzzer_tokens'))
          .rows[0].n,
        0,
      );
      await db.query(
        'update public.staff_roles set active=true where user_id=$1',
        [ids.cashier],
      );
      await db.query(
        'update public.organization_memberships set active=true,full_name=$2 where user_id=$1',
        [ids.cashier, 'Test cashier'],
      );
      await db.query('insert into auth.sessions(id,user_id) values($1,$1)', [
        ids.cashier,
      ]);
      const edge = localBareeqEdge(service, ids.cashier);
      async function counterCheckout(
        quantity,
        requestKey = crypto.randomUUID(),
      ) {
        const order = {
          branch_id: ids.branch,
          source: 'cashier',
          fulfillment: 'dine_in',
          customer_name: '',
          payment_method: 'cash',
          items: [{ product_id: 'latte', quantity, modifier_ids: [] }],
        };
        const quote = await edge('quote', { order });
        return edge('create', {
          order: { ...order, quote_hash: quote.quote_hash },
          key: requestKey,
          token: 'a'.repeat(64),
        });
      }
      const order = await counterCheckout(2, key);
      const id = order.id;
      const staff = (next = null, user = ids.cashier, session = ids.cashier) =>
        service('bareeq_buzzer_staff', [id, user, session, next]);
      const queue = () =>
        service('bareeq_buzzer_queue', [ids.cashier, ids.cashier]);
      const preparing = await ledger(id);
      assert.equal(preparing.preparation, 'preparing');
      assert.equal(Number(preparing.quantity), -40);
      assert.equal(Number(preparing.payments), 1);
      assert.equal(await balance(), before - 40);
      assert.ok(
        (await queue()).some(
          (row) => row.id === id && row.preparation_status === 'preparing',
        ),
      );
      const { url, token, state } = order.tracking;
      assert.equal(state, 'ready');
      assert.ok(new URL(url).pathname.endsWith('/track-order/' + token));
      const receipt = async (orderId) =>
        (
          await db.query(
            `select o.*, (select jsonb_agg(to_jsonb(i)) from public.order_items i where i.order_id=o.id) as order_items
         from public.orders o where o.id=$1`,
            [orderId],
          )
        ).rows[0];
      const firstReceipt = await receipt(id);
      assert.equal(await decodeReceiptQr(firstReceipt, order.tracking), url);
      assert.match(token, /^[a-f0-9]{64}$/);
      assert.equal((await counterCheckout(2, key)).id, id);
      assert.equal((await staff()).url, url);
      assert.equal(
        await service('bareeq_buzzer_public', ['0'.repeat(64)]),
        null,
      );
      assert.equal(await service('bareeq_buzzer_public', [id]), null);
      await assert.rejects(
        asRole('anon', null, () => rpc('bareeq_buzzer_public', [token])),
        /permission denied/,
      );
      await assert.rejects(
        staff('ready', ids.cashier, crypto.randomUUID()),
        /FORBIDDEN/,
      );
      await db.query(
        'delete from public.membership_branches where organization_id=$1 and user_id=$2 and branch_id=$3',
        [org, ids.cashier, ids.branch],
      );
      await assert.rejects(staff('ready'), /NOT_FOUND/);
      assert.ok(!(await queue()).some((row) => row.id === id));
      assert.equal((await ledger(id)).preparation, 'preparing');
      await db.query(
        'insert into public.membership_branches(organization_id,user_id,branch_id) values($1,$2,$3)',
        [org, ids.cashier, ids.branch],
      );
      await assert.rejects(staff('collected'), /INVALID_TRANSITION/);
      const status = await service('bareeq_buzzer_public', [
        token,
        JSON.stringify({
          endpoint: 'https://fcm.googleapis.com/fcm/send/test',
        }),
        'ar',
      ]);
      assert.deepEqual(Object.keys(status).sort(), [
        'branch',
        'number',
        'push',
        'sound',
        'status',
      ]);
      assert.equal(status.status, 'preparing');
      assert.equal(
        (await db.query('select * from public.bareeq_buzzer_claim()')).rows
          .length,
        0,
      );
      assert.deepEqual(await staff('ready'), {
        status: 'ready',
        changed: true,
      });
      assert.deepEqual(await staff('ready'), {
        status: 'ready',
        changed: false,
      });
      assert.equal(
        (await service('bareeq_buzzer_public', [token])).status,
        'ready',
      );
      const claims = await db.query(
        'select * from public.bareeq_buzzer_claim_branded()',
      );
      assert.equal(claims.rows.length, 1);
      assert.equal(claims.rows[0].language, 'ar');
      assert.equal(String(claims.rows[0].order_number), String(order.number));
      assert.ok(claims.rows[0].cafe_name);
      assert.equal(
        (await db.query('select * from public.bareeq_buzzer_claim()')).rows
          .length,
        0,
      );
      assert.deepEqual(await staff('collected'), {
        status: 'collected',
        changed: true,
      });
      assert.deepEqual(await staff('collected'), {
        status: 'collected',
        changed: false,
      });
      assert.equal(
        (await service('bareeq_buzzer_public', [token])).status,
        'collected',
      );
      assert.deepEqual(await staff('details'), {
        readyBy: 'Test cashier',
        collectedBy: 'Test cashier',
        timezone: 'Africa/Cairo',
      });
      assert.equal((await staff()).url, url);
      assert.equal(await balance(), before - 40);
      assert.deepEqual(await ledger(id), {
        ...preparing,
        preparation: 'collected',
      });
      assert.equal(
        (
          await db.query(
            "select count(*) n from public.order_events where order_id=$1 and event like 'preparation.%'",
            [id],
          )
        ).rows[0].n,
        3,
      );
      assert.equal(
        (
          await db.query(
            'select count(*) n from private.digital_buzzer_push where order_id=$1',
            [id],
          )
        ).rows[0].n,
        0,
      );
      const settings = (value) =>
        service('bareeq_buzzer_settings', [
          ids.owner,
          ids.owner,
          org,
          value ? JSON.stringify(value) : null,
        ]);
      const defaults = await settings();
      await assert.rejects(
        settings({ ...defaults, enabled: 'true' }),
        /INVALID_SETTINGS/,
      );
      await settings({ ...defaults, print_qr: false });
      assert.deepEqual(await staff(), { state: 'not_applicable' });
      assert.equal(
        (await service('bareeq_buzzer_public', [token])).status,
        'collected',
      );
      await settings({ ...defaults, enabled: false });
      assert.equal(await service('bareeq_buzzer_public', [token]), null);
      const disabled = await create({
        fulfillment: 'dine_in',
        quantity: 1,
        actor: ids.owner,
      });
      assert.equal((await ledger(disabled.id)).preparation, null);
      await settings(defaults);
      const originalSale = await ledger(disabled.id);
      const beforeRecovery = await balance();
      const recovered = await edge('buzzer_receipt', { order_id: disabled.id });
      assert.equal(recovered.state, 'ready');
      assert.deepEqual(
        await edge('buzzer_receipt', { order_id: disabled.id }),
        recovered,
      );
      assert.deepEqual(await ledger(disabled.id), {
        ...originalSale,
        preparation: 'preparing',
      });
      assert.equal(await balance(), beforeRecovery);
      const second = await counterCheckout(1);
      const secondTracking = second.tracking;
      const secondReceipt = await receipt(second.id);
      assert.notEqual(secondTracking.url, url);
      assert.equal(
        await decodeReceiptQr(secondReceipt, secondTracking),
        secondTracking.url,
      );
      const secondStatus = await edge(
        'buzzer_track',
        { token: secondTracking.token },
        false,
      );
      assert.equal(String(secondStatus.number), String(second.number));
      assert.equal(secondStatus.status, 'preparing');
      const byNumber = await edge(
        'buzzer_track_number',
        { number: String(second.number) },
        false,
      );
      assert.equal(String(byNumber.number), String(second.number));
      assert.equal(byNumber.status, 'preparing');
      assert.equal(byNumber.push, false);
      assert.equal('token' in byNumber, false);
      await assert.rejects(
        edge('buzzer_track_number', { number: '99999999' }, false),
        /NOT_FOUND/,
      );
      assert.equal(
        (await service('bareeq_buzzer_public', [token])).status,
        'collected',
      );
      await db.query(
        'update private.digital_buzzer_tokens set expires_at=now()-make_interval(mins=>1) where order_id=$1',
        [id],
      );
      assert.equal(await service('bareeq_buzzer_public', [token]), null);
      assert.deepEqual(await staff(), { state: 'unavailable' });
      await service('bareeq_buzzer_cleanup', []);
      assert.equal((await ledger(id)).preparation, 'collected');
      await db.query('delete from auth.sessions where user_id=$1', [
        ids.cashier,
      ]);
      await db.query(
        'update public.staff_roles set active=false where user_id=$1',
        [ids.cashier],
      );
      await db.query(
        'update public.organization_memberships set active=false where user_id=$1',
        [ids.cashier],
      );
    },
  );
  await t.test(
    'menu product and versioned recipes save together without stock changes',
    async () => {
      const product = {
        id: 'integrated-recipe',
        slug: 'integrated-recipe',
        name: 'Integrated recipe',
        category_id: 'coffee',
        price_minor: 4500,
        available: true,
        active: true,
        image: '',
      };
      const save = (
        record,
        recipes = [],
        key = crypto.randomUUID(),
        organization = org,
      ) =>
        asRole('authenticated', ids.owner, () =>
          rpc('menu_product_save', [
            organization,
            'menu.product.save',
            key,
            JSON.stringify({ branch_id: ids.branch, product: record, recipes }),
          ]),
        );
      const read = (id) =>
        asRole('authenticated', ids.owner, () =>
          rpc('menu_recipes_read', [org, ids.branch, id]),
        );
      const movements = () =>
        db
          .query('select count(*) n from public.stock_movements')
          .then((r) => r.rows[0].n);
      const originalMovements = await movements();
      const historical = () =>
        db
          .query(
            'select to_jsonb(c)::text as row from public.order_inventory_costs c order by to_jsonb(c)::text',
          )
          .then((r) => r.rows);
      const oldCosts = await historical();
      const advanced = () =>
        db
          .query(
            "select * from public.recipe_versions where product_id='special' order by id",
          )
          .then((r) => r.rows);
      const oldAdvanced = await advanced();
      const originalSpecial = (
        await db.query("select * from public.products where id='special'")
      ).rows[0];
      await save({
        ...originalSpecial,
        available: false,
        description: 'Updated menu description',
      });
      assert.deepEqual(await advanced(), oldAdvanced);
      await assert.rejects(save(product), /RECIPE_INCOMPLETE/);
      assert.equal(
        (
          await db.query('select id from public.products where id=$1', [
            product.id,
          ])
        ).rows.length,
        0,
      );
      await save({ ...product, available: false });
      const packaging = await cmd('item.save', {
        sku: 'INTEGRATED-RECIPE-CUP',
        name: 'Cup',
        base_unit: 'piece',
      });
      const base = {
        version: 0,
        fulfillment: 'all',
        ingredients: [
          { item_id: beans.id, quantity: '18.5' },
          { item_id: packaging.id, quantity: '1' },
        ],
      };
      const counter = {
        ...base,
        fulfillment: 'counter',
        ingredients: [{ item_id: beans.id, quantity: '20' }],
      };
      const key = crypto.randomUUID();
      assert.deepEqual(
        await save(product, [base, counter], key),
        await save(product, [base, counter], key),
      );
      assert.equal((await read(product.id)).ingredients.length, 2);
      const statuses = await asRole('authenticated', ids.owner, () =>
        rpc('menu_recipes_read', [org, ids.branch]),
      );
      assert.equal(statuses[product.id], 'complete');
      assert.equal(statuses.untracked, 'not_tracked');
      await assert.rejects(
        save({ ...product, name: 'Must roll back' }, [
          { ...base, version: 1 },
          {
            ...counter,
            version: 1,
            ingredients: [{ item_id: packaging.id, quantity: 1.5 }],
          },
        ]),
        /WHOLE_PIECES_REQUIRED/,
      );
      assert.equal((await read(product.id)).version, 1);
      assert.equal(
        (
          await db.query('select name from public.products where id=$1', [
            product.id,
          ])
        ).rows[0].name,
        product.name,
      );
      await save({ ...product, available: false }, [
        { ...base, version: 1, ingredients: [] },
      ]);
      assert.equal((await read(product.id)).ingredients.length, 0);
      assert.equal(
        (
          await db.query(
            "select count(*) n from public.recipe_versions where product_id=$1 and fulfillment='counter'",
            [product.id],
          )
        ).rows[0].n,
        1,
      );
      await assert.rejects(
        save(product, [], crypto.randomUUID(), crypto.randomUUID()),
        /FORBIDDEN/,
      );
      assert.equal(await movements(), originalMovements);
      assert.deepEqual(await historical(), oldCosts);
      await cmd('opening', {
        branch_id: ids.branch,
        item_id: packaging.id,
        quantity: '3',
        unit_cost_minor: '25',
        reason: 'Recipe packaging test',
      });
      await save(product, [
        { ...base, version: 2 },
        { ...base, version: 1, fulfillment: 'counter' },
      ]);
      const sale = await create({
        product: product.id,
        quantity: 2,
        actor: ids.owner,
      });
      const consumption = (
        await db.query(
          'select item_id,quantity_change from public.stock_movements where order_id=$1',
          [sale.id],
        )
      ).rows;
      assert.equal(
        Number(
          consumption.find((row) => row.item_id === beans.id).quantity_change,
        ),
        -37,
      );
      assert.equal(
        Number(
          consumption.find((row) => row.item_id === packaging.id)
            .quantity_change,
        ),
        -2,
      );
    },
  );
  await t.test(
    'direct purchases use real full receiving, keep legacy orders, and roll back receiving failures',
    async () => {
      const milk = await cmd('item.save', {
        name: 'Direct milk',
        sku: 'DIRECT-MILK',
        base_unit: 'ml',
      });
      const cups = await cmd('item.save', {
        name: 'Direct cups',
        sku: 'DIRECT-CUPS',
        base_unit: 'piece',
      });
      const tiny = await cmd('item.save', {
        name: 'Direct tiny',
        sku: 'DIRECT-TINY',
        base_unit: 'ml',
      });
      const vendor = await cmd('vendor.save', { name: 'Direct supplier' });
      const link = (item, unit_id, pack_size, quoted_cost_minor) =>
        cmd('vendor_item.save', {
          vendor_id: vendor.id,
          item_id: item.id,
          purchase_label: 'Pack',
          unit_id,
          pack_size,
          quoted_cost_minor,
        });
      const ml = await link(milk, 'l', '1', '4000');
      const pcs = await link(cups, 'piece', '100', '5500');
      const small = await link(tiny, 'ml', '0.001', '100');
      await cmd('opening', {
        branch_id: ids.branch,
        item_id: milk.id,
        quantity: '1000',
        unit_cost_minor: '2',
        reason: 'Opening stock for weighted cost',
      });
      const line = (item, pack, quantity, unit_cost_minor) => ({
        item_id: item.id,
        package_version: pack.version,
        quantity,
        unit_cost_minor,
      });
      const items = [line(milk, ml, '5', '5000'), line(cups, pcs, '2', '6000')];
      const payload = {
        vendor_id: vendor.id,
        branch_id: ids.branch,
        purchase_date: '2026-12-09',
        reference: 'DIRECT-001',
        items,
      };
      const record = (data, key = crypto.randomUUID(), organization = org) =>
        asRole('authenticated', ids.owner, () =>
          rpc('record_purchase', [
            organization,
            'purchase.record',
            key,
            JSON.stringify(data),
          ]),
        );
      const legacy = await cmd('purchase.create', {
        branch_id: ids.branch,
        vendor_id: vendor.id,
        items: [{ item_id: milk.id, quantity: '2', unit_cost_minor: '4000' }],
      });
      const partial = await cmd('purchase.create', {
        branch_id: ids.branch,
        vendor_id: vendor.id,
        items: [{ item_id: milk.id, quantity: '2', unit_cost_minor: '4000' }],
      });
      await cmd('purchase.order', { id: partial.id });
      await cmd('purchase.receive', {
        id: partial.id,
        items: [{ item_id: milk.id, quantity: '1' }],
      });
      const old = await db.query(
        'select * from public.purchases where id in ($1,$2) order by id',
        [legacy.id, partial.id],
      );
      const key = crypto.randomUUID();
      const paymentCount = () =>
        db
          .query('select count(*) as n from public.payments')
          .then((r) => r.rows[0].n);
      const paymentsBefore = await paymentCount();
      const result = await record(payload, key);
      assert.equal(await paymentCount(), paymentsBefore);
      assert.deepEqual(await record(payload, key), result);
      assert.equal(result.status, 'received');
      const detail = await asRole('authenticated', ids.owner, () =>
        rpc('inventory_read', [
          org,
          ids.branch,
          'purchase',
          1,
          '',
          result.id,
          '',
        ]),
      );
      assert.equal(detail.vendor_name, 'Direct supplier');
      assert.equal(Number(detail.total_minor), 37000);
      assert.equal(Number(detail.additional_cost_minor), 0);
      assert.deepEqual(
        detail.items
          .map((x) => [
            Number(x.received_quantity) * Number(x.base_factor),
            Number(x.landed_total_minor),
            Number(x.discount_minor),
            Number(x.tax_minor),
          ])
          .sort((a, b) => a[0] - b[0]),
        [
          [200, 12000, 0, 0],
          [5000, 25000, 0, 0],
        ],
      );
      const receipts = await db.query(
        'select id from public.purchase_receipts where purchase_id=$1',
        [result.id],
      );
      assert.deepEqual(receipts.rows, [{ id: result.receipt_id }]);
      assert.equal(
        (
          await db.query(
            'select count(*) n from public.stock_movements where reference_id=$1',
            [result.receipt_id],
          )
        ).rows[0].n,
        2,
      );
      const balance = (
        await db.query(
          'select quantity,value_minor from public.stock_balances where branch_id=$1 and item_id=$2',
          [ids.branch, milk.id],
        )
      ).rows[0];
      assert.equal(Number(balance.quantity), 7000);
      assert.equal(Number(balance.value_minor), 31000);
      assert.deepEqual(
        (
          await db.query(
            'select * from public.purchases where id in ($1,$2) order by id',
            [legacy.id, partial.id],
          )
        ).rows,
        old.rows,
      );
      const pending = await asRole('authenticated', ids.owner, () =>
        rpc('inventory_read', [
          org,
          ids.branch,
          'purchases',
          1,
          '',
          null,
          'pending',
        ]),
      );
      assert.ok(
        pending.rows.some((row) => row.id === legacy.id) &&
          pending.rows.some((row) => row.id === partial.id),
      );
      assert.ok(!pending.rows.some((row) => row.id === result.id));
      const snapshot = () =>
        db
          .query(
            'select (select count(*) from public.purchases) purchases,(select count(*) from public.purchase_receipts) receipts,(select count(*) from public.stock_movements) movements,(select count(*) from public.payments) payments',
          )
          .then((r) => r.rows[0]);
      const before = await snapshot();
      await assert.rejects(
        record({
          ...payload,
          items: [items[0], line(tiny, small, '0.000001', '100')],
        }),
        /QUANTITY_PRECISION_EXCEEDED/,
      );
      await assert.rejects(
        record({ ...payload, branch_id: crypto.randomUUID() }),
        /FORBIDDEN/,
      );
      await assert.rejects(
        record(payload, crypto.randomUUID(), crypto.randomUUID()),
        /FORBIDDEN/,
      );
      assert.deepEqual(await snapshot(), before);
      assert.equal(
        Number(
          (
            await db.query(
              'select quoted_cost_minor from public.vendor_items where vendor_id=$1 and item_id=$2',
              [vendor.id, milk.id],
            )
          ).rows[0].quoted_cost_minor,
        ),
        4000,
      );
    },
  );
  await t.test(
    'supplier and packages save atomically, preserve purchase snapshots, and never move stock',
    async () => {
      const save = (
        supplier,
        packages = [],
        key = crypto.randomUUID(),
        branch = ids.branch,
        organization = org,
      ) =>
        asRole('authenticated', ids.owner, () =>
          rpc('supplier_save', [
            organization,
            'supplier.save',
            key,
            JSON.stringify({ branch_id: branch, supplier, packages }),
          ]),
        );
      const links = (vendor, view = 'vendor_items_edit') =>
        asRole('authenticated', ids.owner, () =>
          rpc('inventory_read', [org, ids.branch, view, 1, '', vendor, '']),
        );
      const empty = await save({ name: 'Supplier without items' });
      assert.equal((await links(empty.id)).total, 0);
      const [coffee, milk, cups] = await Promise.all(
        ['g', 'ml', 'piece'].map((base_unit, index) =>
          db
            .query(
              'insert into public.inventory_items(organization_id,name,sku,base_unit) values($1,$2,$2,$3) returning id',
              [org, `SUPPLIER-PKG-${index}`, base_unit],
            )
            .then((r) => r.rows[0]),
        ),
      );
      const pack = (item, unit_id, pack_size, quoted_cost_minor) => ({
        item_id: item.id,
        purchase_label: 'Package',
        unit_id,
        pack_size,
        quoted_cost_minor,
      });
      const packages = [
        pack(coffee, 'kg', '1', '30000'),
        pack(milk, 'l', '12', '60000'),
        pack(cups, 'piece', '500', '150000'),
      ];
      const snapshot = async () =>
        (
          await db.query(
            'select (select count(*) from public.stock_movements) movements,(select count(*) from public.stock_balances) balances',
          )
        ).rows[0];
      const before = await snapshot();
      const key = crypto.randomUUID();
      const vendor = await save(
        { name: 'Supplier package test' },
        packages,
        key,
      );
      assert.equal(
        (await save({ name: 'Supplier package test' }, packages, key)).id,
        vendor.id,
      );
      await assert.rejects(
        save({ name: 'supplier PACKAGE TEST' }),
        /DUPLICATE_SUPPLIER/,
      );
      const rows = (await links(vendor.id)).rows;
      assert.equal(rows.length, 3);
      const forItem = (id) => rows.find((row) => row.item_id === id);
      assert.equal(
        Number(forItem(coffee.id).quoted_cost_minor) /
          Number(forItem(coffee.id).base_factor),
        30,
      );
      assert.equal(
        Number(forItem(milk.id).quoted_cost_minor) /
          Number(forItem(milk.id).pack_size),
        5000,
      );
      assert.equal(
        Number(forItem(cups.id).quoted_cost_minor) /
          Number(forItem(cups.id).base_factor),
        300,
      );
      assert.deepEqual(await snapshot(), before);
      const purchase = () =>
        cmd('purchase.create', {
          branch_id: ids.branch,
          vendor_id: vendor.id,
          items: [
            { item_id: milk.id, quantity: '1', unit_cost_minor: '60000' },
          ],
        });
      const po = await purchase();
      await cmd('purchase.order', { id: po.id });
      await cmd('purchase.receive', {
        id: po.id,
        items: [{ item_id: milk.id, quantity: '1' }],
      });
      const history = () =>
        db
          .query('select * from public.purchase_items where purchase_id=$1', [
            po.id,
          ])
          .then((r) => r.rows);
      const oldHistory = await history();
      const beforeEdit = await snapshot();
      const updated = await save(
        { id: vendor.id, version: vendor.version, name: 'Supplier updated' },
        [
          {
            ...packages[0],
            version: forItem(coffee.id).version,
            quoted_cost_minor: '35000',
            preferred: true,
          },
          { item_id: milk.id, version: forItem(milk.id).version, remove: true },
          pack(beans, 'g', '150', '1000'),
        ],
      );
      assert.equal((await links(vendor.id)).total, 4);
      assert.equal((await links(vendor.id, 'vendor_items')).total, 3);
      assert.equal(
        Number(
          (await links(vendor.id)).rows.find((row) => row.item_id === coffee.id)
            .quoted_cost_minor,
        ),
        35000,
      );
      assert.equal(
        (await links(vendor.id)).rows.find((row) => row.item_id === milk.id)
          .enabled,
        false,
      );
      await assert.rejects(purchase(), /VENDOR_ITEM_REQUIRED/);
      assert.deepEqual(await history(), oldHistory);
      assert.deepEqual(await snapshot(), beforeEdit);
      for (const invalid of [
        { ...packages[2], pack_size: '1.5' },
        { ...packages[2], quoted_cost_minor: '-1' },
        { ...packages[2], unit_id: 'kg' },
      ]) {
        await assert.rejects(
          save(
            {
              id: vendor.id,
              version: updated.version,
              name: 'Rollback supplier',
            },
            [{ ...invalid, version: forItem(cups.id).version }],
          ),
        );
        assert.equal(
          (
            await db.query('select name from public.vendors where id=$1', [
              vendor.id,
            ])
          ).rows[0].name,
          'Supplier updated',
        );
      }
      await assert.rejects(
        save({ name: 'Duplicate links' }, [packages[0], packages[0]]),
        /DUPLICATE_SUPPLIER_ITEM/,
      );
      await assert.rejects(
        save(
          { name: 'Other branch' },
          [],
          crypto.randomUUID(),
          crypto.randomUUID(),
        ),
        /FORBIDDEN/,
      );
      await assert.rejects(
        save(
          { name: 'Other tenant' },
          [],
          crypto.randomUUID(),
          ids.branch,
          crypto.randomUUID(),
        ),
        /FORBIDDEN/,
      );
    },
  );
  await t.test(
    'editing metadata and initializing branch stock commits together exactly once',
    async () => {
      const metadata = {
        name: 'Original edit item',
        sku: 'OPENING-EDIT-TEST',
        base_unit: 'g',
        minimum_quantity: '0',
      };
      const item = await cmd('item.save', metadata);
      const payload = {
        ...metadata,
        id: item.id,
        version: item.version,
        name: 'Edited item',
        active: true,
        branch_id: ids.branch,
        opening: { unit_id: 'kg', quantity: '5', unit_cost_minor: '30000' },
      };
      const edit = (data, key = crypto.randomUUID()) =>
        asRole('authenticated', ids.owner, () =>
          rpc('inventory_create_with_opening', [
            org,
            'item.edit_with_opening',
            key,
            JSON.stringify(data),
          ]),
        );
      const readItem = async () =>
        (
          await db.query(
            'select name,version from public.inventory_items where id=$1',
            [item.id],
          )
        ).rows[0];
      const readLedger = async () =>
        (
          await db.query(
            'select quantity_change,value_change_minor from public.stock_movements where item_id=$1',
            [item.id],
          )
        ).rows;
      const original = await readItem();
      await assert.rejects(
        edit({ ...payload, opening: { ...payload.opening, unit_id: 'ml' } }),
        /INCOMPATIBLE_UNIT/,
      );
      assert.deepEqual(await readItem(), original);
      assert.deepEqual(await readLedger(), []);
      const key = crypto.randomUUID();
      const changed = await edit(payload, key);
      assert.deepEqual(await edit(payload, key), changed);
      await assert.rejects(edit(payload), /VERSION_CONFLICT/);
      const edited = await readItem();
      assert.equal(edited.name, 'Edited item');
      await assert.rejects(
        edit({ ...payload, version: changed.version, name: 'Must roll back' }),
        /OPENING_STOCK_ALREADY_RECORDED_OR_INVALID/,
      );
      assert.deepEqual(await readItem(), edited);
      const ledger = await readLedger();
      assert.equal(ledger.length, 1);
      assert.equal(Number(ledger[0].quantity_change), 5000);
      assert.equal(Number(ledger[0].value_change_minor), 150000);
      await cmd('item.save', {
        ...metadata,
        id: item.id,
        version: changed.version,
        name: 'Metadata only',
      });
      assert.deepEqual(await readLedger(), ledger);
    },
  );
  await t.test(
    'item creation and optional opening stock share an atomic, idempotent transaction',
    async () => {
      const metadata = {
        name: 'Opening test beans',
        name_ar: '',
        sku: 'OPENING-TEST',
        category: '',
        base_unit: 'g',
        minimum_quantity: '0',
      };
      const payload = {
        ...metadata,
        branch_id: ids.branch,
        opening: {
          unit_id: 'kg',
          quantity: '5',
          unit_cost_minor: '30000',
          notes: 'Delivery check',
        },
      };
      const create = (data, key = crypto.randomUUID(), user = ids.owner) =>
        asRole('authenticated', user, () =>
          rpc('inventory_create_with_opening', [
            org,
            'item.create_with_opening',
            key,
            JSON.stringify(data),
          ]),
        );
      const key = crypto.randomUUID();
      const item = await create(payload, key);
      assert.equal((await create(payload, key)).id, item.id);
      await assert.rejects(create(payload));
      await assert.rejects(
        create(
          { ...payload, opening: { ...payload.opening, quantity: '6' } },
          key,
        ),
        /IDEMPOTENCY_CONFLICT/,
      );
      const movements = await asRole('authenticated', ids.owner, () =>
        rpc('stock_movements_read', [
          org,
          ids.branch,
          1,
          '',
          item.id,
          'opening',
        ]),
      );
      assert.equal(movements.total, 1);
      const movement = movements.rows[0];
      assert.equal(Number(movement.quantity_change), 5000);
      assert.equal(Number(movement.value_change_minor), 150000);
      assert.equal(
        Number(movement.value_change_minor) / Number(movement.quantity_change),
        30,
      );
      assert.equal(movement.actor_id, ids.owner);
      assert.equal(Number(movement.balance_after), 5000);
      await cmd('item.save', {
        ...metadata,
        id: item.id,
        version: item.version,
        name: 'Edited beans',
      });
      const balance = (
        await db.query(
          'select quantity,value_minor from public.stock_balances where item_id=$1',
          [item.id],
        )
      ).rows[0];
      assert.equal(Number(balance.quantity), 5000);
      assert.equal(Number(balance.value_minor), 150000);
      const without = await cmd('item.save', {
        ...metadata,
        sku: 'NO-OPENING-TEST',
      });
      assert.equal(
        (
          await db.query(
            'select * from public.stock_movements where item_id=$1',
            [without.id],
          )
        ).rows.length,
        0,
      );
      const pieces = await create({
        ...payload,
        sku: 'OPENING-PCS',
        base_unit: 'piece',
        opening: { unit_id: 'piece', quantity: '100', unit_cost_minor: '0' },
      });
      const volume = await create({
        ...payload,
        sku: 'OPENING-VOLUME',
        base_unit: 'ml',
        minimum_quantity: '2500',
        opening: { unit_id: 'l', quantity: '200', unit_cost_minor: '5000' },
      });
      const volumeBalance = (
        await db.query(
          'select quantity,value_minor from public.stock_balances where item_id=$1',
          [volume.id],
        )
      ).rows[0];
      assert.equal(Number(volumeBalance.quantity), 200000);
      assert.equal(Number(volumeBalance.value_minor), 1000000);
      assert.equal(Number(volume.minimum_quantity), 2500);
      assert.equal(
        Number(
          (
            await db.query(
              'select quantity from public.stock_balances where item_id=$1',
              [pieces.id],
            )
          ).rows[0].quantity,
        ),
        100,
      );
      for (const [unit_id, quantity, unit_cost_minor] of [
        ['kg', '1', '0'],
        ['piece', '1.5', '0'],
        ['piece', '0', '0'],
        ['piece', '1', ''],
        ['piece', '1', '-1'],
      ]) {
        await assert.rejects(
          create({
            ...payload,
            sku: 'OPENING-INVALID',
            base_unit: 'piece',
            opening: { unit_id, quantity, unit_cost_minor },
          }),
        );
        assert.equal(
          (
            await db.query(
              "select id from public.inventory_items where organization_id=$1 and sku='OPENING-INVALID'",
              [org],
            )
          ).rows.length,
          0,
        );
      }
      await assert.rejects(
        create(
          { ...payload, sku: 'OPENING-CASHIER' },
          crypto.randomUUID(),
          ids.cashier,
        ),
        /FORBIDDEN/,
      );
      await assert.rejects(
        create({
          ...payload,
          sku: 'OPENING-OTHER-BRANCH',
          branch_id: crypto.randomUUID(),
        }),
        /FORBIDDEN/,
      );
    },
  );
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
  await migration('20261212221500_instapay_on_collection.sql');
  await migration('20261212221501_collection_payment_and_delivery_zones.sql');
  await t.test(
    'collection checkout creates no InstaPay payment until authorized collection',
    async () => {
      await db.query(
        'update public.staff_roles set active=true where user_id=$1',
        [ids.cashier],
      );
      await db.query(
        'update public.organization_memberships set active=true where user_id=$1',
        [ids.cashier],
      );
      await db.query(
        'insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing',
        [ids.cashier],
      );
      await db.query(
        'insert into public.membership_branches(organization_id,user_id,branch_id) values($1,$2,$3) on conflict do nothing',
        [org, ids.cashier, ids.branch],
      );
      const item = await cmd('item.save', {
        sku: 'collection-test',
        name: 'Collection test beans',
        base_unit: 'g',
      });
      await cmd('opening', {
        branch_id: ids.branch,
        item_id: item.id,
        quantity: '100',
        unit_cost_minor: '2',
        reason: 'Opening',
      });
      await db.exec(
        "insert into public.products(id,slug,name,category_id,price_minor) values('collection-test','collection-test','Collection test coffee','coffee',10000)",
      );
      await recipe('collection-test', [{ item_id: item.id, quantity: '18.5' }]);
      const stock = async () =>
        Number(
          (
            await db.query(
              'select quantity from public.stock_balances where item_id=$1 and branch_id=$2',
              [item.id, ids.branch],
            )
          ).rows[0].quantity,
        );
      const edge = localBareeqEdge(
        (name, args) => asRole('service_role', null, () => rpc(name, args)),
        ids.cashier,
      );
      const base = {
        branch_id: ids.branch,
        source: 'web',
        fulfillment: 'takeaway',
        customer_name: 'Test customer',
        phone: '01012345678',
        payment_method: 'instapay',
        items: [
          {
            product_id: 'collection-test',
            quantity: 1,
            variant_id: null,
            modifier_ids: [],
          },
        ],
      };
      const setup = await edge(
        'checkout_methods',
        { branch_id: ids.branch, fulfillment: 'takeaway' },
        false,
      );
      assert.deepEqual(setup, { cash: true, instapay: true, zones: [] });
      const quote = await edge('quote', { order: base }, false);
      assert.equal(quote.instapay_details, undefined);
      const request = {
        order: { ...base, quote_hash: quote.quote_hash },
        key: crypto.randomUUID(),
        token: 'b'.repeat(64),
      };
      const before = await stock();
      const order = await edge('create', request, false);
      assert.equal(order.status, 'new');
      assert.equal(order.payment_collection_mode, 'on_delivery');
      assert.equal(order.payment_method, 'instapay');
      assert.equal((await edge('create', request, false)).id, order.id);
      const paymentCount = async () =>
        Number(
          (
            await db.query(
              'select count(*) n from public.payments where order_id=$1',
              [order.id],
            )
          ).rows[0].n,
        );
      assert.equal(await paymentCount(), 0);
      assert.equal(await stock(), before);
      for (const user of [ids.cashier, ids.owner]) {
        const visible = await asRole('authenticated', user, () =>
          db.query('select payment_method from public.orders where id=$1', [
            order.id,
          ]),
        );
        assert.equal(visible.rows[0]?.payment_method, 'instapay');
      }
      await assert.rejects(
        edge('collect_payment', { id: order.id }),
        /INVALID_COLLECTION_STATE/,
      );
      await transition(order.id, 'accepted');
      await transition(order.id, 'preparing');
      assert.equal(await stock(), before - 18.5);
      await transition(order.id, 'ready');
      await assert.rejects(
        edge('collect_payment', { id: order.id }, false),
        /UNAUTHENTICATED/,
      );
      await assert.rejects(
        transition(order.id, 'completed'),
        /PAYMENT_NOT_COLLECTED/,
      );
      const day = (
        await db.query(
          "select (now() at time zone 'Africa/Cairo')::date::text as day",
        )
      ).rows[0].day;
      const reported = async () =>
        Number(
          (
            await asRole('service_role', null, () =>
              rpc('bareeq_report', [day, ids.branch, ids.owner, ids.owner]),
            )
          ).collected_instapay_minor,
        );
      const beforeCollection = await reported();
      const collected = await edge('collect_payment', { id: order.id });
      const retry = await edge('collect_payment', {
        id: order.id,
        reference: 'later retry',
      });
      assert.deepEqual(collected, retry);
      assert.equal(collected.status, 'collected');
      assert.equal(await paymentCount(), 1);
      assert.equal(
        await reported(),
        beforeCollection + Number(order.total_minor),
      );
      await transition(order.id, 'completed');
      assert.equal(await stock(), before - 18.5);
      const cash = await create({
        source: 'web',
        fulfillment: 'takeaway',
        payment: 'cash',
        product: 'collection-test',
      });
      assert.equal(cash.status, 'new');
      assert.equal(cash.payment_collection_mode, 'on_delivery');
      assert.equal(
        (
          await db.query(
            'select status from public.payments where order_id=$1',
            [cash.id],
          )
        ).rows[0].status,
        'unpaid',
      );

      const deliveryMethods = await edge(
        'checkout_methods',
        { branch_id: ids.branch, fulfillment: 'delivery' },
        false,
      );
      assert.equal(deliveryMethods.instapay, true);
      assert.equal(
        (
          await edge(
            'checkout_methods',
            { branch_id: ids.branch, fulfillment: 'dine_in' },
            false,
          )
        ).instapay,
        true,
      );
      const zone = deliveryMethods.zones.find(
        (option) => option.name_en === 'Test zone',
      );
      assert.equal(Number(zone.fee_minor), 2500);
      const delivery = {
        ...base,
        fulfillment: 'delivery',
        address: '10 Test Street',
        delivery_zone_id: zone.id,
      };
      const databaseQuote = await asRole('service_role', null, () =>
        rpc('bareeq_quote', [JSON.stringify(delivery)]),
      );
      const deliveryQuote = await edge('quote', { order: delivery }, false);
      assert.deepEqual(deliveryQuote, databaseQuote);
      assert.equal(Number(deliveryQuote.delivery_minor), 2500);
      await assert.rejects(
        edge(
          'quote',
          { order: { ...delivery, delivery_zone_id: crypto.randomUUID() } },
          false,
        ),
        /DELIVERY_ZONE_UNAVAILABLE/,
      );
      await db.query(
        'update public.delivery_zones set minimum_minor=10001 where id=$1',
        [zone.id],
      );
      await assert.rejects(
        edge('quote', { order: delivery }, false),
        /DELIVERY_MINIMUM_NOT_MET/,
      );
      await db.query(
        'update public.delivery_zones set minimum_minor=$2 where id=$1',
        [zone.id, zone.minimum_minor],
      );
      await db.query(
        'update public.delivery_zones set fee_minor=2700,version=version+1 where id=$1',
        [zone.id],
      );
      const deliveryRequest = {
        order: { ...delivery, quote_hash: deliveryQuote.quote_hash },
        key: crypto.randomUUID(),
        token: 'c'.repeat(64),
      };
      const requote = await edge('create', deliveryRequest, false);
      assert.equal(requote.price_changed, true);
      assert.equal(Number(requote.quote.delivery_minor), 2700);
      const deliveryOrder = await edge(
        'create',
        {
          ...deliveryRequest,
          order: { ...delivery, quote_hash: requote.quote.quote_hash },
        },
        false,
      );
      assert.equal(deliveryOrder.status, 'new');
      assert.equal(deliveryOrder.payment_method, 'instapay');
      assert.equal(deliveryOrder.delivery_zone_snapshot.zone_id, zone.id);
      assert.equal(Number(deliveryOrder.delivery_minor), 2700);
      const config = await asRole('authenticated', ids.owner, () =>
        rpc('operations_config', [org]),
      );
      const branch = config.branches.find(
        (row) => row.branch_id === ids.branch,
      );
      await asRole('authenticated', ids.owner, () =>
        rpc('operations_save', [
          org,
          'branch',
          JSON.stringify({
            ...branch,
            id: ids.branch,
            instapay_on_collection: false,
          }),
        ]),
      );
      await assert.rejects(
        edge('quote', { order: delivery }, false),
        /PAYMENT_METHOD_UNAVAILABLE/,
      );
      assert.equal(
        (
          await edge(
            'checkout_methods',
            { branch_id: ids.branch, fulfillment: 'takeaway' },
            false,
          )
        ).cash,
        true,
      );
    },
  );
  await t.test(
    'guided count approvals and cashier password policy',
    async () => {
      const count = (
        action,
        payload,
        key = crypto.randomUUID(),
        user = ids.owner,
      ) =>
        asRole('authenticated', user, () =>
          rpc('management_command', [
            org,
            action,
            key,
            JSON.stringify(payload),
          ]),
        );
      const service = (name, args) =>
        asRole('service_role', null, () => rpc(name, args));
      await db.query(
        'update public.staff_roles set must_change_password=true where user_id=$1',
        [ids.cashier],
      );
      await db.query(
        'update public.organization_memberships set must_change_password=true where user_id=$1 and organization_id=$2',
        [ids.cashier, org],
      );
      await migration('20261217190000_founder_count_and_cashier_passwords.sql');
      assert.equal(
        (
          await db.query(
            'select must_change_password from public.staff_roles where user_id=$1',
            [ids.cashier],
          )
        ).rows[0].must_change_password,
        false,
      );
      const employee = crypto.randomUUID();
      await db.query('insert into auth.users(id,email) values($1,$2)', [
        employee,
        'guided-count-employee@example.invalid',
      ]);
      await service('bareeq_employee_provision', [
        org,
        ids.owner,
        ids.owner,
        employee,
        '654321',
        'Guided employee',
        '',
        '',
        false,
        [ids.branch],
      ]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1)', [
        employee,
      ]);
      assert.equal(
        await service('bareeq_staff', [employee, employee]),
        'cashier',
      );
      await assert.rejects(
        service('bareeq_employee_reset_authorize', [
          org,
          ids.cashier,
          ids.cashier,
          employee,
        ]),
        /FORBIDDEN/,
      );
      await service('bareeq_employee_reset_authorize', [
        org,
        ids.owner,
        ids.owner,
        employee,
      ]);
      await service('bareeq_password_done', [employee, false]);
      assert.equal(await service('bareeq_staff', [employee, employee]), null);
      const session = await count('count.create', {
        branch_id: ids.branch,
        mode: 'partial',
        item_ids: [beans.id],
      });
      const detail = () =>
        asRole('authenticated', ids.owner, () =>
          rpc('management_read', [
            org,
            ids.branch,
            'count',
            1,
            '',
            session.id,
            '',
          ]),
        );
      const list = await asRole('authenticated', ids.owner, () =>
        rpc('management_read', [
          org,
          ids.branch,
          'counts',
          1,
          session.id,
          null,
          'in_progress',
        ]),
      );
      assert.equal(list.rows[0].counted_count, 0);
      assert.equal(list.summary.in_progress, 1);
      assert.equal((await detail()).summary.can_approve, true);
      assert.equal((await detail()).rows[0].expected, null);
      await assert.rejects(
        count('count.finalize', { id: session.id }),
        /COUNT_INCOMPLETE/,
      );
      const previous = await balance();
      await count('count.measure', {
        id: session.id,
        item_id: beans.id,
        quantity: String(previous - 1),
      });
      await assert.rejects(
        count(
          'count.finalize',
          { id: session.id },
          crypto.randomUUID(),
          ids.cashier,
        ),
        /FORBIDDEN/,
      );
      await cmd('waste', {
        branch_id: ids.branch,
        item_id: beans.id,
        quantity: '2',
        reason: 'Post-measurement movement',
      });
      const key = crypto.randomUUID();
      const result = await count('count.finalize', { id: session.id }, key);
      assert.deepEqual(
        await count('count.finalize', { id: session.id }, key),
        result,
      );
      await assert.rejects(
        count('count.finalize', { id: session.id }),
        /COUNT_INCOMPLETE/,
      );
      assert.equal(await balance(), previous - 3);
      assert.equal((await detail()).summary.status, 'approved');
      const ledger = await db.query(
        "select quantity_change from public.stock_movements where reference_id=$1 and kind='adjustment'",
        [session.id],
      );
      assert.deepEqual(
        ledger.rows.map((row) => Number(row.quantity_change)),
        [-1],
      );
    },
  );
  await t.test(
    'simplified delivery areas preserve historical settings without blocking checkout',
    async () => {
      await migration('20261217195000_delivery_area_form.sql');
      const owner = (name, args) =>
        asRole('authenticated', ids.owner, () => rpc(name, args));
      const config = await owner('operations_config', [org]);
      const existing = config.zones.find(
        (zone) => zone.name_en === 'Test zone',
      );
      await db.query(
        'update public.delivery_zones set minimum_minor=90000, estimated_minutes=25 where id=$1',
        [existing.id],
      );
      const save = (payload) =>
        owner('operations_save', [org, 'zone', JSON.stringify(payload)]);
      const draft = {
        name_en: 'Simple area',
        name_ar: 'منطقة',
        governorate_id: existing.governorate_id,
        fee_minor: 1000,
        active: true,
        branch_ids: [ids.branch],
      };
      const id = await save(draft);
      await assert.rejects(
        save({
          ...draft,
          name_en: 'Foreign area',
          branch_ids: [ids.otherBranch],
        }),
        /INVALID_BRANCH_ASSIGNMENT/,
      );
      await assert.rejects(
        save({ ...draft, name_en: 'Unassigned area', branch_ids: [] }),
        /BRANCH_REQUIRED/,
      );
      await save({
        ...draft,
        id: existing.id,
        version: existing.version,
        name_en: existing.name_en,
        name_ar: existing.name_ar,
      });
      const rows = (await owner('operations_config', [org])).zones;
      assert.equal(Number(rows.find((row) => row.id === id).minimum_minor), 0);
      assert.equal(rows.find((row) => row.id === id).estimated_minutes, null);
      assert.equal(
        rows.find((row) => row.id === existing.id).estimated_minutes,
        25,
      );
      assert.equal(
        Number(rows.find((row) => row.id === existing.id).minimum_minor),
        90000,
      );
      const methods = await asRole('service_role', null, () =>
        rpc('bareeq_checkout_methods', [ids.branch, 'delivery']),
      );
      assert.equal(
        Number(
          methods.zones.find((zone) => zone.id === existing.id).minimum_minor,
        ),
        0,
      );
      const quote = await db.query(
        'select private.delivery_zone_quote($1,$2,100) value',
        [existing.id, ids.branch],
      );
      assert.equal(Number(quote.rows[0].value.fee_minor), 1000);
    },
  );
  await t.test(
    'offline allocations reserve stock atomically and survive lease expiry and revocation',
    async () => {
      await migration('20261217200000_offline_counter_allocation.sql');
      const device = crypto.randomUUID();
      const allocate = (items, branch = ids.branch) =>
        asRole(
          'postgres',
          ids.owner,
          async () =>
            (
              await db.query(
                'select private.offline_counter_allocate($1,$2,$3,$4,60,$5) lease',
                [org, branch, ids.cashier, device, JSON.stringify(items)],
              )
            ).rows[0].lease,
        );
      const reserved = async () =>
        Number(
          (
            await db.query(
              'select reserved_quantity from public.stock_balances where item_id=$1 and branch_id=$2',
              [beans.id, ids.branch],
            )
          ).rows[0].reserved_quantity,
        );
      const before = await balance();
      const prior = await reserved();
      await assert.rejects(
        allocate({ [beans.id]: '1', [milk.id]: '999999999' }),
        /OFFLINE_ALLOCATION_UNAVAILABLE/,
      );
      assert.equal(await reserved(), prior);
      assert.equal(
        (
          await db.query(
            'select count(*) n from private.offline_counter_leases',
          )
        ).rows[0].n,
        0,
      );
      const replayItem = (
        await db.query(
          "select id from public.inventory_items where sku='collection-test'",
        )
      ).rows[0].id;
      const lease = await allocate({
        [beans.id]: String(before - prior - 1),
        [replayItem]: '74',
      });
      assert.equal(await reserved(), before - 1);
      await assert.rejects(
        allocate({ [beans.id]: '1' }),
        /offline_counter_one_open_lease/,
      );
      await assert.rejects(
        cmd('waste', {
          branch_id: ids.branch,
          item_id: beans.id,
          quantity: '2',
          reason: 'Allocation guard',
        }),
        /INSUFFICIENT_STOCK/,
      );
      await assert.rejects(
        create({ quantity: 2, fulfillment: 'dine_in', actor: ids.owner }),
        /INSUFFICIENT_STOCK/,
      );
      await assert.rejects(
        create({ source: 'web', fulfillment: 'takeaway', quantity: 2 }),
        /INSUFFICIENT_STOCK/,
      );
      await migration('20261217201500_offline_counter_replay.sql');
      const snapshot = await asRole(
        'postgres',
        ids.owner,
        async () =>
          (
            await db.query('select private.offline_counter_pin($1,$2,$3) id', [
              lease,
              JSON.stringify([
                {
                  product_id: 'collection-test',
                  quantity: 2,
                  variant_id: null,
                  modifier_ids: [],
                },
              ]),
              'cash',
            ])
          ).rows[0].id,
      );
      const plan = (
        await db.query(
          'select total_minor from private.offline_counter_snapshots where id=$1',
          [snapshot],
        )
      ).rows[0];
      const transaction = crypto.randomUUID();
      const occurred = new Date().toISOString();
      const replay = async (key, amount = Number(plan.total_minor)) =>
        (
          await db.query(
            'select private.offline_counter_replay($1,$2,$3,$4,$5,$6,$6) result',
            [lease, key, snapshot, amount, occurred, ids.cashier],
          )
        ).rows[0].result;
      const saved = await replay(transaction);
      assert.equal(saved.status, 'synchronized', JSON.stringify(saved));
      assert.deepEqual(await replay(transaction), saved);
      await assert.rejects(
        replay(transaction, 0),
        /OFFLINE_IDEMPOTENCY_CONFLICT/,
      );
      const mismatch = await replay(crypto.randomUUID(), 0);
      assert.equal(mismatch.status, 'requires_attention');
      const collected = (
        await db.query(
          'select count(*) n from public.payments where order_id=$1 and status=$2',
          [saved.order_id, 'collected'],
        )
      ).rows[0];
      assert.equal(collected.n, 1);
      const movements = (
        await db.query(
          'select quantity_change from public.stock_movements where order_id=$1',
          [saved.order_id],
        )
      ).rows;
      assert.equal(movements.length, 1);
      const used = -Number(movements[0].quantity_change);
      assert.equal(used, 37);
      await migration('20261217202500_offline_counter_carts.sql');
      const pinOption = (product_id) =>
        asRole(
          'postgres',
          ids.owner,
          async () =>
            (
              await db.query(
                'select private.offline_counter_pin($1,$2,$3) id',
                [
                  lease,
                  JSON.stringify([
                    { product_id, quantity: 1, modifier_ids: [] },
                  ]),
                  'cash',
                ],
              )
            ).rows[0].id,
        );
      await db.exec(
        "insert into public.products(id,slug,name,category_id,price_minor) values('offline-extra','offline-extra','Offline extra','coffee',3000)",
      );
      await recipe('offline-extra', [{ item_id: beans.id, quantity: '2.5' }]);
      const options = [
        await pinOption('collection-test'),
        await pinOption('offline-extra'),
      ];
      const selected = options.map((option_id) => ({ option_id, quantity: 1 }));
      const total = (
        await db.query(
          'select sum(total_minor) n from private.offline_counter_snapshots where id=any($1::uuid[])',
          [options],
        )
      ).rows[0].n;
      await migration('20261217204000_offline_device_replay_gateway.sql');
      const digest = 'a'.repeat(64);
      const binding = (hash) =>
        asRole('service_role', null, () =>
          rpc('bareeq_offline_bind', [
            lease,
            device,
            hash,
            ids.owner,
            ids.owner,
          ]),
        );
      await binding(digest);
      await binding(digest);
      await assert.rejects(
        binding('b'.repeat(64)),
        /OFFLINE_DEVICE_ALREADY_BOUND/,
      );
      const workspaceArgs = [lease, device, digest, ids.cashier, ids.cashier];
      const issued = await asRole('service_role', null, () =>
        rpc('bareeq_offline_workspace', workspaceArgs),
      );
      assert.equal(issued.employeeId, ids.cashier);
      assert.equal(issued.branchId, ids.branch);
      assert.equal(issued.installationId, device);
      assert.ok(issued.options.some((option) => option.id === options[0]));
      assert.equal(issued.remaining[replayItem], '37000000');
      const earlier = (
        await db.query(
          "select (((now() at time zone 'Africa/Cairo')::date-1)+time '23:30') at time zone 'Africa/Cairo' as value",
        )
      ).rows[0].value;
      await db.query(
        "update private.offline_counter_leases set issued_at=$2::timestamptz-make_interval(hours=>1), expires_at=$2::timestamptz+interval '7 hours' where id=$1",
        [lease, earlier],
      );
      const mixedKey = crypto.randomUUID();
      const mixedReplay = (selection = selected, hash = digest) =>
        asRole('service_role', null, () =>
          rpc('bareeq_offline_sync', [
            lease,
            device,
            hash,
            mixedKey,
            JSON.stringify(selection),
            total,
            earlier,
            ids.cashier,
            ids.cashier,
          ]),
        );
      await assert.rejects(mixedReplay(selected, 'b'.repeat(64)), /FORBIDDEN/);
      const businessDays = (
        await db.query(
          "select ($1::timestamptz at time zone 'Africa/Cairo')::date::text sale_day,(now() at time zone 'Africa/Cairo')::date::text sync_day",
          [earlier],
        )
      ).rows[0];
      const reportFor = (day) =>
        asRole('service_role', null, () =>
          rpc('bareeq_report', [day, ids.branch, ids.owner, ids.owner]),
        );
      const beforeSaleDay = await reportFor(businessDays.sale_day);
      const beforeSyncDay = await reportFor(businessDays.sync_day);
      const mixed = await mixedReplay();
      assert.equal(mixed.status, 'synchronized', JSON.stringify(mixed));
      assert.deepEqual(await mixedReplay(), mixed);
      await assert.rejects(
        mixedReplay(selected.slice(0, 1)),
        /OFFLINE_IDEMPOTENCY_CONFLICT/,
      );
      assert.equal(
        (
          await db.query(
            'select count(*) n from public.order_items where order_id=$1',
            [mixed.order_id],
          )
        ).rows[0].n,
        2,
      );
      const dates = (
        await db.query(
          'select o.created_at,p.verified_at,r.processed_at from public.orders o join public.payments p on p.order_id=o.id join private.offline_counter_replays r on r.transaction_id=$2 where o.id=$1',
          [mixed.order_id, mixedKey],
        )
      ).rows[0];
      assert.equal(
        new Date(dates.created_at).toISOString(),
        new Date(earlier).toISOString(),
      );
      assert.equal(
        new Date(dates.verified_at).toISOString(),
        new Date(earlier).toISOString(),
      );
      assert.ok(new Date(dates.processed_at) > new Date(earlier));
      const saleDay = await reportFor(businessDays.sale_day);
      const syncDay = await reportFor(businessDays.sync_day);
      assert.equal(
        Number(saleDay.revenue_minor) - Number(beforeSaleDay.revenue_minor),
        Number(total),
      );
      assert.equal(
        Number(saleDay.collected_minor) - Number(beforeSaleDay.collected_minor),
        Number(total),
      );
      assert.equal(syncDay.revenue_minor, beforeSyncDay.revenue_minor);
      assert.equal(syncDay.collected_minor, beforeSyncDay.collected_minor);
      const beanDebit = Number(
        (
          await db.query(
            'select quantity_change from public.stock_movements where order_id=$1 and item_id=$2',
            [mixed.order_id, beans.id],
          )
        ).rows[0].quantity_change,
      );
      await db.query(
        'update private.offline_counter_leases set expires_at=now()-make_interval(mins=>1) where id=$1',
        [lease],
      );
      await asRole('postgres', ids.owner, () =>
        db.query('select private.offline_counter_revoke($1,$2)', [org, lease]),
      );
      assert.equal(await reserved(), before - 1 + beanDebit);
      assert.equal(await balance(), before + beanDebit);
      const state = (
        await db.query(
          'select revoked_at,closed_at from private.offline_counter_leases where id=$1',
          [lease],
        )
      ).rows[0];
      assert.ok(state.revoked_at);
      assert.equal(state.closed_at, null);
      await migration('20261217205000_offline_counter_close.sql');
      const close = (id, transactions, user = ids.owner) =>
        asRole(
          'postgres',
          user,
          async () =>
            (
              await db.query(
                'select private.offline_counter_close($1,$2,$3,$4) value',
                [org, id, transactions, 'Verified test terminal journal'],
              )
            ).rows[0].value,
        );
      await assert.rejects(
        close(lease, [transaction, mixedKey]),
        /OFFLINE_REPLAY_NOT_SETTLED/,
      );
      assert.equal(await reserved(), before - 1 + beanDebit);
      const unused = (
        await db.query(
          'insert into private.offline_counter_leases(organization_id,branch_id,employee_id,installation_id,expires_at) values($1,$2,$3,$4,now()+make_interval(hours=>1)) returning id',
          [org, ids.branch2, ids.cashier, crypto.randomUUID()],
        )
      ).rows[0].id;
      await db.query(
        'insert into public.stock_balances(organization_id,branch_id,item_id,quantity,reserved_quantity) values($1,$2,$3,100,12) on conflict (organization_id,branch_id,item_id) do update set quantity=100,reserved_quantity=12',
        [org, ids.branch2, beans.id],
      );
      await db.query(
        'insert into private.offline_counter_allocations values($1,$2,12)',
        [unused, beans.id],
      );
      await assert.rejects(close(unused, []), /OFFLINE_LEASE_STILL_ACTIVE/);
      await db.query(
        'update private.offline_counter_leases set expires_at=now() where id=$1',
        [unused],
      );
      await assert.rejects(close(unused, [], ids.cashier), /FORBIDDEN/);
      await assert.rejects(
        close(unused, [crypto.randomUUID()]),
        /OFFLINE_REPLAY_NOT_SETTLED/,
      );
      const closed = await close(unused, []);
      assert.equal(closed.released[beans.id], 12);
      assert.equal((await close(unused, [])).closed_at, closed.closed_at);
      const stock = (
        await db.query(
          'select quantity,reserved_quantity from public.stock_balances where organization_id=$1 and branch_id=$2 and item_id=$3',
          [org, ids.branch2, beans.id],
        )
      ).rows[0];
      assert.equal(Number(stock.quantity), 100);
      assert.equal(Number(stock.reserved_quantity), 0);
      await migration('20261218173000_offline_counter_initialize.sql');
      const initialize = (installation, user = ids.cashier, orgId = org) =>
        asRole('service_role', null, () =>
          rpc('bareeq_offline_initialize', [
            orgId,
            ids.branch2,
            installation,
            'a'.repeat(64),
            user,
            user,
          ]),
        );
      const automaticDevice = crypto.randomUUID();
      await assert.rejects(initialize(automaticDevice, ids.owner), /FORBIDDEN/);
      await assert.rejects(
        initialize(automaticDevice, ids.cashier, crypto.randomUUID()),
        /FORBIDDEN/,
      );
      await db.query(
        'insert into public.membership_branches(organization_id,user_id,branch_id) values($1,$2,$3) on conflict do nothing',
        [org, ids.cashier, ids.branch2],
      );
      const automatic = await initialize(automaticDevice);
      assert.equal(automatic.installationId, automaticDevice);
      assert.ok(automatic.options.length > 0);
      assert.equal(
        (await initialize(automaticDevice)).leaseId,
        automatic.leaseId,
      );
      await assert.rejects(
        initialize(crypto.randomUUID()),
        /OFFLINE_BRANCH_DEVICE_IN_USE/,
      );
      const allocated = (
        await db.query(
          'select quantity,reserved_quantity from public.stock_balances where organization_id=$1 and branch_id=$2 and item_id=$3',
          [org, ids.branch2, beans.id],
        )
      ).rows[0];
      assert.equal(Number(allocated.quantity), 100);
      assert.ok(
        Number(allocated.reserved_quantity) > 0 &&
          Number(allocated.reserved_quantity) <= 10,
      );
      await migration('20261220173000_offline_inventory_snapshots.sql');
      await migration('20261220193000_offline_snapshot_refresh.sql');
      const upgraded = await initialize(automaticDevice);
      assert.equal(upgraded.snapshotOnly, true);
      assert.notEqual(upgraded.leaseId, automatic.leaseId);
      assert.equal(upgraded.ingredients[beans.id].unit, 'g');
      await db.query(
        "update private.offline_counter_leases set issued_at=now()-interval '9 hours', expires_at=now()-interval '1 hour' where id=$1",
        [upgraded.leaseId],
      );
      const renewed = await initialize(automaticDevice);
      assert.notEqual(renewed.leaseId, upgraded.leaseId);
      assert.equal(
        (await initialize(automaticDevice)).leaseId,
        renewed.leaseId,
      );
      assert.equal(
        (
          await db.query(
            'select closed_at from private.offline_counter_leases where id=$1',
            [upgraded.leaseId],
          )
        ).rows[0].closed_at,
        null,
      );
      await migration('20261220183000_offline_conflict_reconciliation.sql');
      await migration('20261220200000_offline_card_tender.sql');
      const one = await initialize(automaticDevice);
      assert.notEqual(one.leaseId, renewed.leaseId);
      const two = await initialize(crypto.randomUUID());
      assert.notEqual(one.leaseId, two.leaseId);
      assert.deepEqual(one.remaining, two.remaining);
      assert.equal(
        Number(one.remaining[beans.id]),
        (Number(allocated.quantity) - Number(allocated.reserved_quantity)) *
          1000000,
      );
      const snapshotAllocations = (
        await db.query(
          'select count(*) n from private.offline_counter_allocations where lease_id in ($1,$2)',
          [one.leaseId, two.leaseId],
        )
      ).rows[0].n;
      assert.equal(snapshotAllocations, 0);
      const afterSnapshot = (
        await db.query(
          'select reserved_quantity from public.stock_balances where organization_id=$1 and branch_id=$2 and item_id=$3',
          [org, ids.branch2, beans.id],
        )
      ).rows[0].reserved_quantity;
      assert.equal(afterSnapshot, allocated.reserved_quantity);
      const option = one.options.find(
        (option) =>
          option.item.product_id === 'offline-extra' &&
          option.paymentMethod === 'card',
      );
      assert.ok(option);
      const readOrders = () =>
        db
          .query('select count(*) n from public.orders')
          .then((r) => r.rows[0].n);
      const originalOrders = await readOrders();
      await cmd('waste', {
        branch_id: ids.branch2,
        item_id: beans.id,
        quantity: String(
          Number(allocated.quantity) - Number(allocated.reserved_quantity) - 1,
        ),
        reason: 'Concurrent online stock reduction',
      });
      const refreshed = await initialize(one.installationId);
      assert.equal(refreshed.leaseId, one.leaseId);
      assert.equal(refreshed.remaining[beans.id], '1000000');
      assert.deepEqual(refreshed.options, one.options);
      const attemptId = crypto.randomUUID();
      const soldAt = new Date().toISOString();
      const offlineReplay = (transactionId = attemptId, optionId = option.id) =>
        asRole('service_role', null, () =>
          rpc('bareeq_offline_sync', [
            one.leaseId,
            one.installationId,
            'a'.repeat(64),
            transactionId,
            JSON.stringify([{ option_id: optionId, quantity: 1 }]),
            option.priceMinor,
            soldAt,
            ids.cashier,
            ids.cashier,
          ]),
        );
      const conflict = await offlineReplay();
      assert.deepEqual(conflict, {
        status: 'requires_attention',
        issue: 'INSUFFICIENT_STOCK',
      });
      assert.deepEqual(await offlineReplay(), conflict);
      assert.equal(await readOrders(), originalOrders);
      const retained = (
        await db.query(
          'select collected_minor from private.offline_counter_replays where lease_id=$1 and transaction_id=$2',
          [one.leaseId, attemptId],
        )
      ).rows[0];
      assert.equal(Number(retained.collected_minor), Number(option.priceMinor));
      const conflicts = (user) =>
        asRole('authenticated', user, () =>
          rpc('bareeq_offline_conflicts', []),
        );
      const resolve = (user) =>
        asRole('authenticated', user, () =>
          rpc('bareeq_resolve_offline_conflict', [one.leaseId, attemptId]),
        );
      assert.deepEqual(await conflicts(ids.cashier), []);
      const review = (await conflicts(ids.owner)).find(
        (row) => row.transactionId === attemptId,
      );
      assert.ok(
        review?.ingredients.some((ingredient) => ingredient.shortage > 0),
      );
      assert.equal(review.paymentMethod, 'card');
      assert.equal(review.collectedMinor, Number(option.priceMinor));
      await assert.rejects(resolve(ids.cashier), /FORBIDDEN/);
      await assert.rejects(resolve(ids.owner), /INSUFFICIENT_STOCK/);
      assert.equal(await readOrders(), originalOrders);
      await db.query(
        'update public.stock_balances set quantity=100 where organization_id=$1 and branch_id=$2 and item_id=$3',
        [org, ids.branch2, beans.id],
      );
      const resolved = await resolve(ids.owner);
      assert.equal(resolved.status, 'synchronized');
      assert.deepEqual(await resolve(ids.owner), resolved);
      assert.deepEqual(await offlineReplay(), resolved);
      assert.ok(
        !(await conflicts(ids.owner)).some(
          (row) => row.transactionId === attemptId,
        ),
      );
      const payment = await db.query(
        'select amount_minor, verified_at, method from public.payments where order_id=$1',
        [resolved.order_id],
      );
      assert.equal(payment.rows.length, 1);
      assert.equal(
        Number(payment.rows[0].amount_minor),
        Number(option.priceMinor),
      );
      assert.equal(payment.rows[0].method, 'card');
      assert.equal(new Date(payment.rows[0].verified_at).toISOString(), soldAt);
      const movementCount = await db.query(
        'select count(*) n from public.stock_movements where order_id=$1 and item_id=$2',
        [resolved.order_id, beans.id],
      );
      assert.equal(movementCount.rows[0].n, 1);
      const nextSaleId = crypto.randomUUID();
      const nextSale = await offlineReplay(nextSaleId);
      assert.equal(nextSale.status, 'synchronized');
      assert.deepEqual(await offlineReplay(nextSaleId), nextSale);
      const cashOption = one.options.find(
        (candidate) =>
          candidate.item.product_id === option.item.product_id &&
          candidate.paymentMethod === 'cash',
      );
      assert.ok(cashOption);
      await assert.rejects(
        offlineReplay(nextSaleId, cashOption.id),
        /OFFLINE_IDEMPOTENCY_CONFLICT/,
      );
      assert.deepEqual(
        (
          await db.query(
            'select method from public.payments where order_id=$1',
            [nextSale.order_id],
          )
        ).rows,
        [{ method: 'card' }],
      );
    },
  );
});
