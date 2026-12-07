import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { QueryClient } from '@tanstack/react-query';

const exports = {};
new Function(
  'exports',
  ts.transpileModule(
    fs.readFileSync('src/features/auth/hooks/staff-session-policy.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
)(exports);

test('same-account focus and token refresh preserve open workspace state', () => {
  const transitions = [];
  let draft = null;
  const listener = exports.createStaffAccountListener((user) => {
    transitions.push(user);
    draft = null;
  });
  listener('founder'); // INITIAL_SESSION
  draft = { modal: 'opening-stock', amount: '12' };
  listener('founder'); // SIGNED_IN on focus
  listener('founder'); // TOKEN_REFRESHED
  listener('founder'); // another tab emits SIGNED_IN
  assert.deepEqual(draft, { modal: 'opening-stock', amount: '12' });
  assert.deepEqual(transitions, ['founder']);
  listener('cashier');
  assert.equal(draft, null);
  draft = { modal: 'counter-order' };
  listener('cashier');
  assert.deepEqual(draft, { modal: 'counter-order' });
  listener(null);
  assert.equal(draft, null);
  listener(null);
  assert.deepEqual(transitions, ['founder', 'cashier', null]);
});

test('session initialization without a user and subsequent login', () => {
  const transitions = [];
  const listener = exports.createStaffAccountListener((user) =>
    transitions.push(user),
  );
  listener(null);
  listener(null);
  listener('founder');
  assert.deepEqual(transitions, [null, 'founder']);
});

test('focus refresh retains cached data; account switch clears only private queries', () => {
  const client = new QueryClient();
  const listener = exports.createStaffAccountListener(() =>
    client.removeQueries({
      predicate: (q) => exports.isStaffPrivateQuery(q.queryKey),
    }),
  );
  listener('founder');
  client.setQueryData(['staff', 'founder'], { user: 'founder' });
  client.setQueryData(['orders', 'founder'], [{ id: 'order' }]);
  client.setQueryData(['inventory', 'founder', 'branch'], [{ id: 'item' }]);
  client.setQueryData(['report', 'today'], { total: 5 });
  client.setQueryData(
    ['counter-inventory', 'branch', 'catalog'],
    [{ product_id: 'latte' }],
  );
  client.setQueryData(['menu'], [{ id: 'product' }]);
  listener('founder');
  listener('founder');
  assert.deepEqual(client.getQueryData(['inventory', 'founder', 'branch']), [
    { id: 'item' },
  ]);
  assert.deepEqual(client.getQueryData(['staff', 'founder']), {
    user: 'founder',
  });
  listener('cashier');
  assert.equal(client.getQueryData(['staff', 'founder']), undefined);
  assert.equal(client.getQueryData(['orders', 'founder']), undefined);
  assert.equal(client.getQueryData(['report', 'today']), undefined);
  assert.equal(
    client.getQueryData(['counter-inventory', 'branch', 'catalog']),
    undefined,
  );
  assert.equal(
    client.getQueryData(['inventory', 'founder', 'branch']),
    undefined,
  );
  assert.deepEqual(client.getQueryData(['menu']), [{ id: 'product' }]);
  client.clear();
});

test('real access denial is distinct from temporary background errors', () => {
  for (const error of [
    new Error('FORBIDDEN'),
    new Error('UNAUTHENTICATED'),
    { status: 401 },
    { status: 403 },
    { code: '42501' },
  ])
    assert.equal(exports.isStaffAccessDenied(error), true);
  for (const error of [null, new Error('Failed to fetch'), { status: 503 }])
    assert.equal(exports.isStaffAccessDenied(error), false);
});
