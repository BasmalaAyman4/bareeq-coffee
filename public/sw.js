self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // Development can use the unversioned source worker without an offline shell.
      if (!cashierBuild.startsWith('__')) {
        const cache = await caches.open(cashierCache);
        await cache.addAll(
          [...staffDocuments, ...cashierAssets].map(
            (url) => new Request(url, { cache: 'reload', credentials: 'omit' }),
          ),
        );
      }
      await self.skipWaiting();
    })(),
  );
});
const cashierBuild = '__CASHIER_SHELL_VERSION__';
const cashierScope = self.registration.scope;
const cashierCachePrefix = 'bareeq-cashier-shell:' + cashierScope + ':';
const cashierCache = cashierCachePrefix + cashierBuild;
const staffDocuments = ['cashier/index.html', 'dashboard/index.html'].map(
  (path) => new URL(path, cashierScope).href,
);
const staffPaths = new Map();
for (const document of staffDocuments) {
  const path = new URL(document).pathname;
  const directory = path.slice(0, -'index.html'.length);
  for (const alias of [path, directory, directory.slice(0, -1)])
    staffPaths.set(alias, document);
}
const cashierAssets = ['app.js', 'style.css', 'tailwind.css'].map(
  (name) => new URL(name + '?v=' + cashierBuild, cashierScope).href,
);
cashierAssets.push(new URL('assets/bareeq-logo.png', cashierScope).href);
self.addEventListener('fetch', (event) => {
  if (cashierBuild.startsWith('__') || event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && staffPaths.has(url.pathname)) {
    event.respondWith(
      fetch(event.request).catch(
        async () =>
          (await (
            await caches.open(cashierCache)
          ).match(staffPaths.get(url.pathname))) || Response.error(),
      ),
    );
  } else if (cashierAssets.includes(url.href)) {
    event.respondWith(
      (async () =>
        (await (await caches.open(cashierCache)).match(url.href)) ||
        fetch(event.request))(),
    );
  }
});

self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim()),
);
// Do not cache private dashboard responses or order submissions.
function orderUrl(path = '/founder') {
  const scope = new URL(self.registration.scope);
  const target = new URL(path, scope.origin);
  if (target.origin !== scope.origin) return scope.href;
  if (!target.pathname.startsWith(scope.pathname)) {
    target.pathname = scope.pathname + target.pathname.replace(/^\//, '');
  }
  return target.href;
}
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title || 'Bareeq', {
      body: data.body || 'Open Bareeq for the latest orders.',
      icon: /^https:\/\//i.test(data.icon || '')
        ? data.icon
        : orderUrl('/assets/bareeq-logo.png'),
      badge: orderUrl('/assets/bareeq-logo.png'),
      tag: data.tag || 'bareeq',
      renotify: false,
      ...(data.tracking === true ? { vibrate: [150] } : {}),
      data: { url: orderUrl(data.url), tracking: data.tracking === true },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = orderUrl(event.notification.data?.url);
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clients) => {
        for (const client of clients) {
          if (event.notification.data?.tracking) {
            if (client.url === url) return client.focus();
            continue;
          }
          if (client.url.startsWith(self.registration.scope)) {
            await client.navigate(url);
            return client.focus();
          }
        }
        return self.clients.openWindow(url);
      }),
  );
});
