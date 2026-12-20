import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBuildOutput } from '../scripts/build-output.mjs';

function fixture(t) {
  const temp = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'bareeq-build-test-'));
  t.after(() => {
    assert.equal(path.dirname(root), temp);
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function writeBuild(output, name) {
  fs.mkdirSync(path.join(output.directory, 'ritual'), { recursive: true });
  fs.writeFileSync(path.join(output.directory, 'ritual', 'ritual.js'), name);
  fs.writeFileSync(path.join(output.directory, 'index.html'), name);
}

test('failed compilation leaves the last successful website untouched', async (t) => {
  const root = fixture(t);
  const first = createBuildOutput(root);
  writeBuild(first, 'previous');
  await first.publish();
  first.cleanup();
  const failed = createBuildOutput(root);
  writeBuild(failed, 'incomplete');
  failed.cleanup();
  assert.equal(
    fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8'),
    'previous',
  );
});

test('failed publication restores the previous complete website', async (t) => {
  const root = fixture(t);
  const previous = createBuildOutput(root);
  writeBuild(previous, 'previous');
  await previous.publish();
  previous.cleanup();
  const broken = createBuildOutput(root);
  // Simulate an interrupted staging operation without touching live output.
  fs.rmdirSync(broken.directory);
  await assert.rejects(broken.publish(), { code: 'ENOENT' });
  broken.cleanup();
  assert.equal(
    fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8'),
    'previous',
  );
});

test('overlapping builds publish complete matching files without deleting the other staging directory', async (t) => {
  const root = fixture(t);
  const first = createBuildOutput(root);
  const second = createBuildOutput(root);
  assert.notEqual(first.directory, second.directory);
  writeBuild(first, 'first');
  writeBuild(second, 'second');
  await Promise.all([first.publish(), second.publish()]);
  first.cleanup();
  second.cleanup();
  const dist = path.join(root, 'dist');
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assert.equal(
    fs.readFileSync(path.join(dist, 'ritual', 'ritual.js'), 'utf8'),
    html,
  );
  assert.ok(['first', 'second'].includes(html));
  assert.deepEqual(fs.readdirSync(path.join(root, 'work')), []);
});

test('cashier service worker precaches the versioned shell and leaves API requests alone', async () => {
  const { readFile } = await import('node:fs/promises');
  const { runInNewContext } = await import('node:vm');
  const source = (
    await readFile(new URL('../public/sw.js', import.meta.url), 'utf8')
  ).replace('__CASHIER_SHELL_VERSION__', 'test-build');
  const fixtures = new Map();
  const handlers = new Map();
  const scope = 'https://example.test/bareeq-coffee/';
  runInNewContext(source, {
    self: {
      location: new URL(scope),
      registration: { scope },
      addEventListener: (name, handler) => handlers.set(name, handler),
      skipWaiting() {},
    },
    URL,
    Request,
    Response,
    caches: {
      open: async () => ({
        addAll: async (requests) => {
          for (const request of requests) {
            assert.equal(request.credentials, 'omit');
            fixtures.set(request.url, new Response(request.url));
          }
        },
        match: async (url) => fixtures.get(url),
      }),
    },
    fetch: async () => {
      throw new Error('Disconnected');
    },
  });
  let task;
  handlers.get('install')({
    waitUntil: (promise) => {
      task = promise;
    },
  });
  await task;
  assert.ok(fixtures.has(scope + 'app.js?v=test-build'));
  handlers.get('fetch')({
    request: { method: 'GET', mode: 'navigate', url: scope + 'dashboard/' },
    respondWith: (promise) => {
      task = promise;
    },
  });
  assert.equal(await (await task).text(), scope + 'dashboard/index.html');
  for (const route of ['cashier', 'founder']) {
    assert.ok(!fixtures.has(scope + route + '/index.html'));
    handlers.get('fetch')({
      request: {
        method: 'GET',
        mode: 'navigate',
        url: scope + route + '/?order=123',
      },
      respondWith: (response) => {
        task = response;
      },
    });
    assert.equal(
      (await task).headers.get('location'),
      scope + 'dashboard/?order=123',
    );
  }
  for (const request of [
    { method: 'POST', url: scope + 'cashier/' },
    { method: 'GET', url: scope + 'rest/v1/orders' },
    { method: 'GET', mode: 'navigate', url: scope + 'track-order/' },
  ]) {
    handlers.get('fetch')({
      request,
      respondWith: () => assert.fail('Unexpected cache interception'),
    });
  }
  assert.ok(handlers.has('push'));
  assert.ok(handlers.has('notificationclick'));
});

test('offline projection aggregates recipe requirements and refuses incomplete or expired sales', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = (
    await readFile(
      new URL(
        '../src/features/counter/offline/sale-journal.ts',
        import.meta.url,
      ),
      'utf8',
    )
  ).replace(
    './catalog-storage',
    new URL(
      '../src/features/counter/offline/catalog-storage.ts',
      import.meta.url,
    ).href,
  );
  const { stripTypeScriptTypes } = await import('node:module');
  const { projectOfflineSale } = await import(
    'data:text/javascript;base64,' +
      Buffer.from(stripTypeScriptTypes(source)).toString('base64')
  );
  const workspace = {
    leaseId: 'lease',
    expiresAt: 1000,
    paymentMethods: ['cash', 'card'],
    options: {
      latte: {
        name: 'Latte',
        priceMinor: 5000,
        recipeVersion: 'v1',
        requirements: { coffee: '18500000' },
      },
      espresso: {
        name: 'Espresso',
        priceMinor: 3000,
        recipeVersion: 'v2',
        requirements: { coffee: '18000000' },
      },
    },
    remaining: { coffee: '100000000' },
    ingredients: { coffee: { name: 'Coffee Beans', unit: 'g' } },
    cart: [
      { optionId: 'latte', quantity: 2 },
      { optionId: 'espresso', quantity: 1 },
    ],
    cartRevision: 'cart',
  };
  const request = {
    leaseId: 'lease',
    cartRevision: 'cart',
    payment: { method: 'card', collected: true },
  };
  const result = projectOfflineSale(workspace, request, 999);
  assert.equal(result.totalMinor, 13000);
  assert.equal(result.remaining.coffee, '45000000');
  assert.equal(workspace.remaining.coffee, '100000000');
  const next = projectOfflineSale(
    {
      ...workspace,
      remaining: result.remaining,
      cart: [{ optionId: 'latte', quantity: 2 }],
    },
    request,
    999,
  );
  assert.equal(next.remaining.coffee, '8000000');
  assert.throws(
    () => projectOfflineSale(workspace, request, 1000),
    /LEASE_EXPIRED/,
  );
  assert.throws(
    () =>
      projectOfflineSale(
        { ...workspace, remaining: { coffee: '54999999' } },
        request,
        999,
      ),
    {
      message: 'OFFLINE_INSUFFICIENT_STOCK',
      shortages: [
        {
          item_id: 'coffee',
          name: 'Coffee Beans',
          unit: 'g',
          required: '55.000000',
          available: '54.999999',
        },
      ],
    },
  );
  assert.throws(
    () => projectOfflineSale({ ...workspace, options: {} }, request, 999),
    /RECIPE_MISSING/,
  );
  assert.throws(
    () =>
      projectOfflineSale(
        workspace,
        { ...request, payment: { method: 'card', collected: false } },
        999,
      ),
    /PAYMENT_NOT_CONFIRMED/,
  );
});

test('signed offline workspace refuses tampering, another device and expired authorization', async () => {
  const { readFile } = await import('node:fs/promises');
  const { stripTypeScriptTypes } = await import('node:module');
  const source = await readFile(
    new URL(
      '../src/features/counter/offline/workspace-verification.ts',
      import.meta.url,
    ),
    'utf8',
  );
  const { verifyCounterWorkspace } = await import(
    'data:text/javascript;base64,' +
      Buffer.from(stripTypeScriptTypes(source)).toString('base64')
  );
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
  const keys = await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ]);
  const key = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const scope = {
    leaseId: 'lease',
    organizationId: 'org',
    branchId: 'branch',
    employeeId: 'employee',
    installationId: 'device',
  };
  const data = {
    ...scope,
    version: 1,
    issuedAt: 100,
    expiresAt: 200,
    options: [],
    remaining: {},
  };
  const payload = JSON.stringify(data);
  const signature = Buffer.from(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      keys.privateKey,
      new TextEncoder().encode(payload),
    ),
  ).toString('base64');
  const signed = { payload, signature };
  assert.deepEqual(await verifyCounterWorkspace(signed, key, scope, 150), data);
  await assert.rejects(
    verifyCounterWorkspace(
      { ...signed, payload: JSON.stringify({ ...data, expiresAt: 300 }) },
      key,
      scope,
      150,
    ),
    /SIGNATURE_INVALID/,
  );
  await assert.rejects(
    verifyCounterWorkspace(
      signed,
      key,
      { ...scope, installationId: 'another' },
      150,
    ),
    /SCOPE_MISMATCH/,
  );
  await assert.rejects(
    verifyCounterWorkspace(signed, key, scope, 200),
    /LEASE_EXPIRED/,
  );
});

test('legacy staff entry documents redirect with bookmark state', async () => {
  const { staffRedirectScript } = await import('../scripts/document.mjs');
  const { runInNewContext } = await import('node:vm');
  for (const base of ['', '/bareeq-coffee']) {
    for (const [route, expected] of [
      ['/cashier/?order=123#receipt', '/dashboard/?order=123#receipt'],
      [
        '/founder/index.html?view=inventory_overview',
        '/dashboard/?view=inventory_overview',
      ],
      ['/#/cashier?order=123', '/dashboard/?order=123'],
      ['/dashboard/?order=123', '/dashboard/index.html?order=123'],
    ]) {
      const url = new URL(base + route, 'https://example.test');
      let replacement;
      runInNewContext(staffRedirectScript(base, true).slice(8, -9), {
        location: {
          pathname: url.pathname,
          search: url.search,
          hash: url.hash,
          replace: (value) => {
            replacement = value;
          },
        },
      });
      assert.equal(replacement, base + expected);
    }
  }
});
