const storageKey = 'bareeq-active-tracking-v1';
const retention = 24 * 60 * 60 * 1000;
const tokenPattern = /^[a-f0-9]{64}$/;
export type ActiveTracking = { token: string; expires: number };

export function trackingHref(token: string) {
  return '/track-order/#' + token;
}

export function tokenFromOrderLink(input: string, website: string) {
  try {
    const base = new URL(website);
    const url = new URL(input.trim());
    if (url.origin !== base.origin || url.username || url.password) return null;
    const route = base.pathname.replace(/\/$/, '') + '/track-order';
    const path = url.pathname.replace(/\/$/, '');
    const token =
      path === route
        ? url.hash.slice(1)
        : path.startsWith(route + '/')
          ? path.slice(route.length + 1)
          : '';
    return tokenPattern.test(token) ? token : null;
  } catch {
    return null;
  }
}

export function getActiveTracking(): ActiveTracking[] {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? '[]',
    );
    if (!Array.isArray(stored)) return [];
    const active = stored.filter(
      (item) =>
        item &&
        typeof item.token === 'string' &&
        tokenPattern.test(item.token) &&
        Number.isFinite(item.expires) &&
        item.expires > Date.now(),
    );
    if (active.length !== stored.length)
      localStorage.setItem(storageKey, JSON.stringify(active));
    return active.slice(0, 5);
  } catch {
    return [];
  }
}

export function updateActiveTracking(token: string, active: boolean) {
  if (!tokenPattern.test(token)) return;
  try {
    const existing = getActiveTracking();
    const previous = existing.find((item) => item.token === token);
    if (!!previous === active) return;
    const others = existing.filter((item) => item.token !== token);
    const next = active
      ? [{ token, expires: Date.now() + retention }, ...others]
      : others;
    localStorage.setItem(storageKey, JSON.stringify(next.slice(0, 5)));
    window.dispatchEvent(new Event('bareeq:tracking'));
  } catch {
    // Private browsing restrictions should not interrupt live tracking.
  }
}
