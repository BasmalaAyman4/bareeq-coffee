import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

test('storefront tracking keeps same-site active orders and rejects unrelated QR links', () => {
  const tracking = {};
  const storage = new Map();
  new Function(
    'exports',
    'localStorage',
    'window',
    ts.transpileModule(fs.readFileSync('src/lib/active-tracking.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
  )(
    tracking,
    {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
    { dispatchEvent() {} },
  );
  const site = 'https://example.github.io/cafe/';
  const first = 'a'.repeat(64);
  const second = 'b'.repeat(64);
  assert.equal(
    tracking.tokenFromOrderLink(site + 'track-order/' + first, site),
    first,
  );
  assert.equal(
    tracking.tokenFromOrderLink(site + 'track-order/#' + second, site),
    second,
  );
  assert.equal(
    tracking.tokenFromOrderLink(
      'https://other.test/cafe/track-order/' + first,
      site,
    ),
    null,
  );
  assert.equal(
    tracking.tokenFromOrderLink(
      'https://example.github.io/other/track-order/' + first,
      site,
    ),
    null,
  );
  tracking.updateActiveTracking(first, true);
  const expiry = tracking.getActiveTracking()[0].expires;
  tracking.updateActiveTracking(second, true);
  tracking.updateActiveTracking(first, true);
  assert.deepEqual(
    tracking.getActiveTracking().map(({ token }) => token),
    [second, first],
  );
  assert.equal(tracking.getActiveTracking()[1].expires, expiry);
  tracking.rememberOrderNumber(first, '024');
  tracking.updateActiveTracking(first, true, true);
  assert.deepEqual(
    tracking.getActiveTracking().map(({ token }) => token),
    [first, second],
  );
  assert.equal(tracking.getActiveTracking()[0].expires, expiry);
  assert.equal(tracking.getActiveTracking()[0].number, '24');
  assert.equal(tracking.scanTrackingHref(first), '/scan/#' + first);
  assert.equal(tracking.trackingHref(first), '/track-order/#' + first);
  tracking.updateActiveTracking(first, false);
  assert.deepEqual(
    tracking.getActiveTracking().map(({ token }) => token),
    [second],
  );
  assert.equal(
    tracking.extractTrackingToken(
      'https://basmalaayman4.github.io/bareeq-coffee/track-order/' + first,
      site,
      'https://basmalaayman4.github.io/bareeq-coffee/',
    ),
    first,
  );
  assert.equal(
    tracking.extractTrackingToken('/track-order/#' + second, site),
    second,
  );
  assert.equal(tracking.extractTrackingToken(first.toUpperCase(), site), first);
  assert.equal(
    tracking.extractTrackingToken(
      'https://other.test/track-order/' + first,
      site,
    ),
    null,
  );
  assert.equal(tracking.normalizeOrderNumberInput(' #025 '), '25');
  assert.equal(tracking.normalizeOrderNumberInput('٠٢٥'), '25');
  assert.equal(tracking.normalizeOrderNumberInput('0'), null);
  assert.equal(tracking.normalizeOrderNumberInput('abc'), null);
  tracking.rememberOrderNumber(second, '025');
  assert.equal(tracking.findCachedTokenByOrderNumber('25'), second);
});

const capabilities = {};
new Function(
  'exports',
  ts.transpileModule(
    fs.readFileSync('src/lib/order-notification-capability.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(capabilities);

const pushHelpers = {};
new Function(
  'exports',
  ts.transpileModule(fs.readFileSync('src/lib/order-push.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
)(pushHelpers);

test('notification setup rejects an operation that never settles and accepts a completed one', async () => {
  assert.equal(
    await pushHelpers.withNotificationTimeout(
      Promise.resolve('registered'),
      50,
    ),
    'registered',
  );
  await assert.rejects(
    pushHelpers.withNotificationTimeout(new Promise(() => {}), 5),
    /NOTIFICATION_TIMEOUT/,
  );
  await assert.rejects(
    pushHelpers.withNotificationTimeout(
      Promise.reject(new Error('worker denied')),
      50,
    ),
    /worker denied/,
  );
});

test('another order uses the existing push subscription for the same PWA scope', async () => {
  const helpers = {};
  const existing = { endpoint: 'https://fcm.googleapis.com/fcm/send/mock' };
  const scope = '/cafe/';
  const registration = {
    active: true,
    scope: 'https://example.test' + scope,
    pushManager: {
      getSubscription: async () => existing,
      subscribe: async () =>
        assert.fail('Existing subscription should be reused'),
    },
  };
  new Function(
    'exports',
    'navigator',
    ts.transpileModule(fs.readFileSync('src/lib/order-push.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
  )(helpers, {
    serviceWorker: {
      register: async (_script, options) => {
        assert.equal(options.scope, scope);
        return registration;
      },
    },
  });
  const key = Buffer.alloc(65, 4).toString('base64url');
  assert.equal(await helpers.subscribeOrderPush(scope, key), existing);
  assert.equal(await helpers.subscribeOrderPush(scope, key), existing);
});

test('Android supports a regular browser, Apple asks for Home Screen only when needed', () => {
  const probe = {
    secure: true,
    pushApis: true,
    appleMobile: false,
    standalone: false,
    embedded: false,
  };
  const check = (overrides) =>
    capabilities.orderPushCapability({ ...probe, ...overrides });
  assert.equal(check({}), 'background');
  assert.equal(check({ appleMobile: true }), 'home_screen');
  assert.equal(check({ appleMobile: true, standalone: true }), 'background');
  assert.equal(check({ pushApis: false }), 'foreground');
  assert.equal(check({ secure: false }), 'foreground');
  assert.equal(check({ embedded: true }), 'open_browser');
});

function workerFixture({
  fail = false,
  buzzer = false,
  language = 'ar',
  websiteUrl,
} = {}) {
  const calls = [];
  let handler,
    claimed = false,
    buzzerClaimed = false;
  const events = [
    { id: 1, order_id: 'order-1', audience: 'founder' },
    { id: 2, order_id: 'order-2', audience: 'cashier' },
  ];
  const db = {
    async rpc(name) {
      calls.push(name);
      if (name === 'bareeq_runtime')
        return {
          data: {
            worker_secret: 'test',
            vapid_public: 'public',
            vapid_private: 'private',
          },
        };
      if (name === 'bareeq_cleanup_candidates') return { data: [] };
      if (name === 'bareeq_buzzer_cleanup') return { data: null };
      if (name === 'bareeq_buzzer_claim_branded') {
        const data =
          buzzer && !buzzerClaimed
            ? [
                {
                  subscription: {},
                  language,
                  token: 'a'.repeat(64),
                  order_number: 15,
                  cafe_name: 'Bareeq',
                  logo_url: 'https://example.com/logo.png',
                  website_url: websiteUrl,
                },
              ]
            : [];
        buzzerClaimed = true;
        return { data };
      }
      if (name === 'bareeq_claim_notifications') {
        const data = claimed ? [] : events;
        claimed = true;
        return { data };
      }
      throw new Error(name);
    },
    from(table) {
      const query = {
        select() {
          return query;
        },
        eq() {
          return query;
        },
        in() {
          return query;
        },
        update(value) {
          calls.push(['delivered', value]);
          return query;
        },
        then(resolve) {
          return Promise.resolve({
            data:
              table === 'staff_roles'
                ? [{ user_id: 'staff' }]
                : [{ id: 'sub', subscription: {} }],
          }).then(resolve);
        },
      };
      return query;
    },
  };
  const source = fs
    .readFileSync('supabase/functions/bareeq-worker/index.ts', 'utf8')
    .replace(/^import .*;\r?\n/gm, '');
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022 }), {
    createClient: () => db,
    Deno: {
      env: { get() {} },
      serve: (fn) => {
        handler = fn;
      },
    },
    Response,
    URL,
    console,
    webpush: {
      setVapidDetails() {},
      async sendNotification(_, payload) {
        calls.push(['push', JSON.parse(payload)]);
        if (fail) throw new Error('provider unavailable');
      },
    },
  });
  const run = (body = {}, auth = 'Bearer test') =>
    handler(
      new Request('https://worker.test', {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  return { calls, run };
}

test('concurrent worker invocations send one localized pickup notification with its tracking link', async () => {
  const f = workerFixture({ buzzer: true });
  await Promise.all([f.run({ mode: 'notifications' }), f.run()]);
  const pickup = f.calls.filter(
    (call) => call[0] === 'push' && call[1].tracking,
  );
  assert.equal(pickup.length, 1);
  assert.equal(pickup[0][1].title, 'طلبك جاهز! ☕');
  assert.equal(pickup[0][1].body, 'طلب رقم #15 مستنيك عند الكاونتر.\nBareeq');
  assert.equal(pickup[0][1].icon, 'https://example.com/logo.png');
  assert.equal(pickup[0][1].url, '/track-order/' + 'a'.repeat(64));
});

test('English pickup alerts use a direct static tracking page on GitHub Pages', async () => {
  const f = workerFixture({
    buzzer: true,
    language: 'en',
    websiteUrl: 'https://example.github.io/cafe/',
  });
  assert.equal((await f.run({ mode: 'notifications' })).status, 200);
  const pickup = f.calls.find(
    (call) => call[0] === 'push' && call[1].tracking,
  )[1];
  assert.equal(pickup.title, 'Your order is ready! ☕');
  assert.equal(
    pickup.body,
    'Order #15 is waiting for you at the counter.\nBareeq',
  );
  assert.equal(pickup.url, '/track-order/#' + 'a'.repeat(64));
});

test('immediate worker skips cleanup and concurrent scheduled run cannot claim the same events', async () => {
  const f = workerFixture();
  const first = await f.run({ mode: 'notifications' });
  assert.equal(first.status, 200);
  assert.equal(f.calls.includes('bareeq_cleanup_candidates'), false);
  await Promise.all([f.run(), f.run({ mode: 'notifications' })]);
  const pushes = f.calls.filter((c) => c[0] === 'push');
  assert.equal(pushes.length, 2);
  assert.equal(pushes[0][1].url, '/founder?order=order-1');
  assert.equal(pushes[1][1].url, '/cashier?order=order-2');
  assert.ok(f.calls.includes('bareeq_cleanup_candidates'));
});

test('provider failure retains events for scheduled retry', async () => {
  const f = workerFixture({ fail: true });
  assert.equal((await f.run({ mode: 'notifications' })).status, 200);
  assert.equal(f.calls.filter((c) => c[0] === 'delivered').length, 0);
});

test('notification-only mode remains authenticated', async () => {
  const f = workerFixture();
  assert.equal(
    (await f.run({ mode: 'notifications' }, 'Bearer wrong')).status,
    403,
  );
  assert.equal(f.calls.includes('bareeq_claim_notifications'), false);
});

test('wake-up is background work and network failure does not reject checkout', async () => {
  const source = fs.readFileSync(
    'supabase/functions/bareeq-api/index.ts',
    'utf8',
  );
  const helper = source.slice(
    source.indexOf('function dispatchNotifications()'),
    source.indexOf('async function staff('),
  );
  let background;
  const calls = [];
  const context = vm.createContext({
    EdgeRuntime: {
      waitUntil(p) {
        background = p;
      },
    },
    rpc: async () => ({ worker_secret: 'test' }),
    Deno: { env: { get: () => 'https://test.supabase.co' } },
    AbortSignal,
    console: { error: () => calls.push('retry retained') },
    fetch: async (_, options) => {
      calls.push(JSON.parse(options.body));
      throw new Error('offline');
    },
  });
  vm.runInContext(ts.transpile(helper), context);
  assert.equal(vm.runInContext('dispatchNotifications()', context), undefined);
  await background;
  assert.equal(calls[0].mode, 'notifications');
  assert.equal(calls[1], 'retry retained');
});

for (const scope of [
  'https://example.com/',
  'https://example.com/bareeq-coffee/',
]) {
  test('push links remain inside app scope ' + scope, () => {
    const context = vm.createContext({
      URL,
      self: { registration: { scope }, addEventListener() {} },
    });
    vm.runInContext(fs.readFileSync('public/sw.js', 'utf8'), context);
    assert.equal(
      vm.runInContext("orderUrl('/founder?order=123')", context),
      scope + 'dashboard/?order=123',
    );
    assert.equal(
      vm.runInContext("orderUrl('/cashier?order=456')", context),
      scope + 'dashboard/?order=456',
    );
    assert.equal(
      vm.runInContext("orderUrl('https://untrusted.example/path')", context),
      scope,
    );
  });
}

test('customer pickup notification opens its own tracking page without redirecting a cashier tab', async () => {
  const scope = 'https://example.com/cafe/';
  const url = scope + 'track-order/' + 'a'.repeat(64);
  const handlers = {};
  const opened = [];
  const context = vm.createContext({
    URL,
    self: {
      registration: { scope },
      addEventListener: (name, callback) => {
        handlers[name] = callback;
      },
      clients: {
        matchAll: async () => [
          {
            url: scope + 'cashier',
            navigate: () => assert.fail('Cashier should stay on POS'),
          },
        ],
        openWindow: async (target) => opened.push(target),
      },
    },
  });
  vm.runInContext(fs.readFileSync('public/sw.js', 'utf8'), context);
  let pending;
  handlers.notificationclick({
    notification: { data: { url, tracking: true }, close() {} },
    waitUntil: (work) => {
      pending = work;
    },
  });
  await pending;
  assert.deepEqual(opened, [url]);
});

function notificationFixture(permission, failSubscribe = false) {
  const calls = [],
    values = [];
  let cursor = 0;
  const react = {
    useState: (initial) => {
      const index = cursor++;
      if (!(index in values)) values[index] = initial;
      return [
        values[index],
        (next) => {
          values[index] = next;
        },
      ];
    },
    useRef: (initial) => {
      const index = cursor++;
      return (values[index] ??= { current: initial });
    },
    useCallback: (callback) => callback,
    useEffect: () => {},
  };
  const notification = {
    requestPermission: () => {
      calls.push('permission');
      return Promise.resolve(permission);
    },
  };
  const registration = {
    pushManager: {
      getSubscription: async () => null,
      subscribe: async () => {
        calls.push('subscribe');
        if (failSubscribe) throw new Error('Subscription failed');
        return { toJSON: () => ({ endpoint: 'test' }) };
      },
    },
  };
  const AudioContext = class {
    state = 'running';
    currentTime = 0;
    destination = {};
    async resume() {
      calls.push('audio');
    }
    createOscillator() {
      return {
        connect() {},
        disconnect() {},
        frequency: {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        connect() {},
        disconnect() {},
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      };
    }
  };
  const code = ts.transpileModule(
    fs.readFileSync('src/features/orders/hooks/use-notifications.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  const dependencies = {
    react,
    '@/services/api': {
      api: async (action) => {
        calls.push(action);
        return action === 'push_config'
          ? { publicKey: Buffer.from([1, 2, 3]).toString('base64url') }
          : { ok: true };
      },
    },
  };
  const context = vm.createContext({
    Error,
    exports,
    require: (name) => dependencies[name],
    AudioContext,
    Notification: notification,
    window: { Notification: notification, PushManager: {} },
    navigator: {
      serviceWorker: {
        register: async (path) => {
          calls.push(path);
        },
        ready: Promise.resolve(registration),
      },
    },
    location: { pathname: '/bareeq-coffee/founder/' },
    atob,
  });
  vm.runInContext(code, context);
  const render = () => {
    cursor = 0;
    return exports.useNotifications(true, 'staff-id');
  };
  return { render, calls };
}
test('notification permission is requested directly on tap before fetching settings', async () => {
  const f = notificationFixture('granted');
  const pending = f.render().enableAlerts();
  assert.ok(f.calls.includes('permission'));
  assert.ok(!f.calls.includes('push_config'));
  await pending;
  assert.ok(f.calls.includes('/bareeq-coffee/sw.js'));
  assert.ok(f.calls.includes('subscribe'));
  assert.equal(f.render().pushReady, true);
});
test('denied notification permission shows recovery guidance without subscribing', async () => {
  const f = notificationFixture('denied');
  await f.render().enableAlerts();
  assert.ok(!f.calls.includes('subscribe'));
  assert.equal(f.render().pushReady, false);
  assert.match(f.render().notificationMessage, /blocked/);
});
test('push subscription failure stays visible and does not report success', async () => {
  const f = notificationFixture('granted', true);
  await f.render().enableAlerts();
  assert.equal(f.render().pushReady, false);
  assert.match(f.render().notificationMessage, /Subscription failed/);
  assert.equal(f.render().enabling, false);
});
