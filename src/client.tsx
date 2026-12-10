import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './app';
import { basePath, ServerPath } from './router';
import { trackingRoute } from './lib/tracking-route';
const rawPath =
  location.hash.replace(/^#/, '') ||
  location.pathname.slice(basePath().length) ||
  '/';
const appPath = rawPath.replace(/\/index\.html$/, '').replace(/\/$/, '') || '/';
const app = (
  <ServerPath.Provider value={appPath}>
    <App />
  </ServerPath.Provider>
);
// Staff pages depend on an auth session and browser-only Supabase state. They
// intentionally render a fresh client tree so a stale static login shell can
// never cause a React hydration mismatch after deployment.
if (
  trackingRoute(location.pathname) ||
  /^\/(dashboard|founder|cashier)(\/|$)/.test(appPath)
) {
  createRoot(document.getElementById('root')!).render(app);
} else {
  hydrateRoot(document.getElementById('root')!, app);
}
