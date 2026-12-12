import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inventoryDatabase, ids } from './helpers/inventory-database.mjs';
test('management transactions retain history, permissions and stock cutoffs', async (t) => {
  const { db, org, asUser, command } = await inventoryDatabase();
  t.after(() => db.close());
  await db.exec(`create table public.products(id text primary key,name text,active boolean default true);
 create table public.variants(id uuid primary key,product_id text references public.products,name text);
 create table public.modifiers(id uuid primary key,name text);
 create table public.product_modifiers(product_id text,modifier_id uuid);
 alter table public.staff_roles add column user_code text;
 insert into public.products values('latte','Latte',true);`);
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203190859_management_modules.sql',
      'utf8',
    ),
  );
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203191041_management_queries.sql',
      'utf8',
    ),
  );
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261204120000_management_dashboard_completion.sql',
      'utf8',
    ),
  );
  const run = (action, p, key = crypto.randomUUID(), user = ids.owner) =>
    asUser(
      user,
      async () =>
        (
          await db.query(
            'select public.management_command($1,$2,$3,$4) value',
            [org, action, key, p],
          )
        ).rows[0].value,
    );
  const beans = await command('item.save', {
    sku: 'beans',
    name: 'Beans',
    base_unit: 'g',
  });
  await command('opening', {
    branch_id: ids.branch,
    item_id: beans.id,
    quantity: '1000',
    unit_cost_minor: '2',
    reason: 'Opening',
  });
  await t.test(
    'immutable recipes enforce version and reject missing ingredients',
    async () => {
      const p = {
        product_id: 'latte',
        version: 0,
        ingredients: [{ item_id: beans.id, quantity: '18.5' }],
      };
      const key = crypto.randomUUID();
      const first = await run('recipe.save', p, key);
      assert.equal(
        Number(
          (
            await db.query(
              "select ingredients->0->>'quantity' as quantity from public.recipe_versions where id=$1",
              [first.id],
            )
          ).rows[0].quantity,
        ),
        18.5,
      );
      assert.deepEqual(await run('recipe.save', p, key), first);
      await assert.rejects(run('recipe.save', p), /VERSION_CONFLICT/);
      await assert.rejects(
        run('recipe.save', { ...p, version: 1, ingredients: [] }),
        /RECIPE_INCOMPLETE/,
      );
      await assert.rejects(
        db.exec('update public.recipe_versions set version=99'),
        /IMMUTABLE/,
      );
    },
  );
  await t.test(
    'count approval preserves activity after measurement and cannot repeat',
    async () => {
      const c = await run('count.create', { branch_id: ids.branch });
      await run('count.measure', {
        id: c.id,
        item_id: beans.id,
        quantity: '900',
      });
      await command('waste', {
        branch_id: ids.branch,
        item_id: beans.id,
        quantity: '20',
        reason: 'Spillage',
      });
      await run('count.submit', { id: c.id });
      const key = crypto.randomUUID();
      await run('count.approve', { id: c.id }, key);
      await run('count.approve', { id: c.id }, key);
      assert.equal(
        Number(
          (
            await db.query(
              'select quantity from public.stock_balances where item_id=$1',
              [beans.id],
            )
          ).rows[0].quantity,
        ),
        880,
      );
      await assert.rejects(
        run('count.approve', { id: c.id }),
        /INVALID_TRANSITION/,
      );
    },
  );
  await t.test(
    'expenses validate amounts, retain void records and reject cashier',
    async () => {
      const p = {
        branch_id: ids.branch,
        amount_minor: '25000',
        category: 'rent',
        payment_method: 'cash',
        expense_date: '2026-12-03',
        description: 'Test rent',
      };
      await assert.rejects(run('expense.create', { ...p, amount_minor: '-1' }));
      await assert.rejects(
        run('expense.create', p, crypto.randomUUID(), ids.cashier),
        /FORBIDDEN/,
      );
      const e = await run('expense.create', p);
      await run('expense.void', { id: e.id, reason: 'Entry correction' });
      assert.equal(
        Number(
          (
            await db.query(
              'select count(*) from public.operating_expenses where voided_at is not null',
            )
          ).rows[0].count,
        ),
        1,
      );
      await assert.rejects(
        run('expense.void', { id: e.id, reason: 'Again' }),
        /ALREADY_VOIDED/,
      );
    },
  );
  await t.test(
    'authenticated management reads obey branch authorization',
    async () => {
      const read = (branch) =>
        asUser(
          ids.owner,
          async () =>
            (
              await db.query(
                "select public.management_read($1,$2,'catalog') value",
                [org, branch],
              )
            ).rows[0].value,
        );
      assert.equal((await read(ids.branch)).rows[0].recipes.length, 1);
      await assert.rejects(read(ids.otherBranch), /FORBIDDEN/);
    },
  );
  await t.test(
    'new catalog products are linked and counts filter before pagination',
    async () => {
      await db.exec(
        "insert into public.products values('espresso','Espresso',true)",
      );
      const read = (view, filter = '') =>
        asUser(
          ids.owner,
          async () =>
            (
              await db.query(
                "select public.management_read($1,$2,$3,1,'',null,$4) value",
                [org, ids.branch, view, filter],
              )
            ).rows[0].value,
        );
      assert.equal((await read('catalog')).total, 2);
      for (let i = 0; i < 21; i++)
        await run('count.create', {
          branch_id: ids.branch,
          notes: `Count ${i}`,
        });
      const approved = await read('counts', 'approved');
      assert.equal(approved.total, 1);
      assert.equal(approved.rows.length, 1);
      assert.equal(approved.summary.all, 22);
      assert.equal((await read('counts', 'draft')).total, 21);
      assert.equal((await read('counts', 'draft')).rows.length, 20);
    },
  );
});
