const storageKey = 'bareeq-active-tracking-v1';
const retention = 24 * 60 * 60 * 1000;
const tokenPattern = /^[a-f0-9]{64}$/;
export type ActiveTracking = {
  token: string;
  expires: number;
  number?: string;
};

export function trackingHref(token: string) {
  return '/track-order/#' + token;
}

export function scanTrackingHref(token: string) {
  return '/scan/#' + token;
}

export function trackingNumberHref(orderNumber: string) {
  return '/track-order/#number=' + encodeURIComponent(orderNumber);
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

export function extractTrackingToken(
  input: string,
  website: string,
  extraWebsite?: string,
): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (tokenPattern.test(lower)) return lower;
  const direct = tokenFromOrderLink(trimmed, website);
  if (direct) return direct;
  if (extraWebsite) {
    const fromConfigured = tokenFromOrderLink(trimmed, extraWebsite);
    if (fromConfigured) return fromConfigured;
  }
  if (trimmed.startsWith('/')) {
    try {
      const base = new URL(website);
      return (
        tokenFromOrderLink(base.origin + trimmed, website) ??
        tokenFromOrderLink(new URL(trimmed.slice(1), base).href, website)
      );
    } catch {
      return null;
    }
  }
  return null;
}

export function normalizeOrderNumberInput(input: string): string | null {
  const normalized = input
    .trim()
    .replace(/^#/, '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
  if (!/^[0-9]{1,12}$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  return String(value);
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

export function rememberOrderNumber(
  token: string,
  orderNumber: string | number,
) {
  if (!tokenPattern.test(token)) return;
  const normalized = normalizeOrderNumberInput(String(orderNumber));
  if (!normalized) return;
  try {
    const existing = getActiveTracking();
    const index = existing.findIndex((item) => item.token === token);
    if (index === -1 || existing[index].number === normalized) return;
    const next = existing.map((item) =>
      item.token === token ? { ...item, number: normalized } : item,
    );
    localStorage.setItem(storageKey, JSON.stringify(next));
    window.dispatchEvent(new Event('bareeq:tracking'));
  } catch {
    // Private browsing restrictions should not interrupt live tracking.
  }
}

export function findCachedTokenByOrderNumber(
  orderNumber: string,
): string | null {
  const normalized = normalizeOrderNumberInput(orderNumber);
  if (!normalized) return null;
  const match = getActiveTracking().find((item) => item.number === normalized);
  return match?.token ?? null;
}

export function updateActiveTracking(
  token: string,
  active: boolean,
  prioritize = false,
) {
  if (!tokenPattern.test(token)) return;
  try {
    const existing = getActiveTracking();
    const previous = existing.find((item) => item.token === token);
    if (
      !!previous === active &&
      (!active || !prioritize || existing[0] === previous)
    )
      return;
    const others = existing.filter((item) => item.token !== token);
    const next = active
      ? [previous ?? { token, expires: Date.now() + retention }, ...others]
      : others;
    localStorage.setItem(storageKey, JSON.stringify(next.slice(0, 5)));
    window.dispatchEvent(new Event('bareeq:tracking'));
  } catch {
    // Private browsing restrictions should not interrupt live tracking.
  }
}
