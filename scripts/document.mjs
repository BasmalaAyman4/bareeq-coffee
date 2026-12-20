function escapeHtml(value) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
}

// The early script avoids a flash of content before the intro is ready.
const introScript =
  "document.documentElement.setAttribute('data-intro-pending', '');";

function redirectStaffEntry(base, from404) {
  const path = location.pathname
    .replace(/\/index\.html$/, '')
    .replace(/\/$/, '');
  const relative = path.startsWith(base + '/') ? path.slice(base.length) : path;
  const hashRoute = location.hash.match(
    /^#\/(cashier|founder|dashboard)\/?(\?[^#]*)?(#.*)?$/,
  );
  if (hashRoute || /^\/(cashier|founder)$/.test(relative)) {
    const query = hashRoute?.[2] || location.search;
    const hash = hashRoute ? hashRoute[3] || '' : location.hash;
    location.replace(base + '/dashboard/' + query + hash);
  } else if (
    from404 &&
    relative === '/dashboard' &&
    !location.pathname.endsWith('/index.html')
  ) {
    location.replace(
      base + '/dashboard/index.html' + location.search + location.hash,
    );
  }
}

export function staffRedirectScript(base, from404 = false) {
  return `<script>(${redirectStaffEntry.toString()})(${JSON.stringify(base)},${from404});</script>`;
}

export function createStaffRedirect(base) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Staff dashboard | Bareeq</title>${staffRedirectScript(base)}</head><body><a href="${base}/dashboard/">Open staff dashboard</a></body></html>`;
}

export function createDocument(title, content, route) {
  const tracking = route === '/track-order';
  const staff = route === '/dashboard';
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <meta name="theme-color" content="#741F28">
    <title>${escapeHtml(title)} | Bareeq</title>
    <meta name="description" content="Explore Bareeq coffee, cakes and savory bites. Find us in Helwan, Mostafa Safwat Street.">
    <link rel="manifest" href="/${staff ? 'manifest' : 'order-tracking'}.webmanifest">
    <link rel="apple-touch-icon" href="/assets/bareeq-logo.png">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="${staff ? 'Bareeq Staff' : 'Bareeq'}">
    ${tracking || route === '/404' ? '<meta name="referrer" content="no-referrer">' : ''}
    ${tracking ? '<meta name="robots" content="noindex, nofollow">' : ''}
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="mobile-web-app-capable" content="yes">
    <link rel="icon" href="/assets/bareeq-logo.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Alexandria:wght@400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css">
    <link rel="stylesheet" href="/tailwind.css">
    ${tracking ? '' : `<script>${introScript}</script>`}
  </head>
  <body>
    <div id="root">${content}</div>
    <script type="module" src="/app.js"></script>
  </body>
</html>`;
}
