/** Presentation only. Never parse these localized strings back into a payload. */
export type DisplayNumber = number | string | null | undefined;
const formatters = new Map<string, Intl.NumberFormat>();
function formatter(locale: string, options: Intl.NumberFormatOptions) {
  locale = locale === 'ar' ? 'ar-EG' : locale === 'en' ? 'en-EG' : locale;
  const key = JSON.stringify([locale, options]);
  let value = formatters.get(key);
  if (!value) {
    value = new Intl.NumberFormat(locale, {
      ...options,
      numberingSystem: 'latn',
    });
    if (formatters.size >= 128) formatters.clear();
    formatters.set(key, value);
  }
  return value;
}
export function displayLocale() {
  return typeof document !== 'undefined' &&
    document.documentElement.lang.startsWith('ar')
    ? 'ar-EG'
    : 'en-EG';
}
function numeric(value: DisplayNumber): number | null {
  if (
    value == null ||
    (typeof value === 'string' &&
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))
  )
    return null;
  const n = Number(value);
  return Number.isFinite(n) ? (Object.is(n, -0) ? 0 : n) : null;
}
function adaptiveDigits(n: number, usual: number) {
  if (!n || Math.abs(n) >= 10 ** -usual / 2) return usual;
  return Math.max(usual, Math.min(20, Math.ceil(-Math.log10(Math.abs(n))) + 1));
}
export function formatQuantity(
  value: DisplayNumber,
  locale = displayLocale(),
  maximumFractionDigits = 1,
) {
  const n = numeric(value);
  if (n == null) return '—';
  const digits = adaptiveDigits(n, maximumFractionDigits);
  return formatter(locale, {
    maximumFractionDigits: digits,
    ...(n !== 0 && Math.abs(n) < 1e-20 ? { notation: 'scientific' } : {}),
  }).format(n);
}
export function currencyDigits(currency: string) {
  return (
    formatter('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}
export function formatCurrency(
  value: DisplayNumber,
  currency: string,
  locale = displayLocale(),
) {
  const n = numeric(value);
  if (n == null) return '—';
  const digits = currencyDigits(currency);
  return formatter(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}
export function formatMoneyMinor(
  value: DisplayNumber,
  currency: string,
  locale = displayLocale(),
) {
  const n = numeric(value);
  return n == null
    ? '—'
    : formatCurrency(n / 10 ** currencyDigits(currency), currency, locale);
}
export function formatMinorAmount(
  value: DisplayNumber,
  currency: string,
  locale = displayLocale(),
) {
  const n = numeric(value);
  if (n == null) return '—';
  const digits = currencyDigits(currency);
  return formatter(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n / 10 ** digits);
}
export function formatUnitCostMinor(
  value: DisplayNumber,
  currency: string,
  locale = displayLocale(),
) {
  const n = numeric(value);
  if (n == null) return '—';
  const major = n / 10 ** currencyDigits(currency);
  return formatter(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 0,
    maximumFractionDigits: adaptiveDigits(major, 6),
    ...(major !== 0 && Math.abs(major) < 1e-20
      ? { notation: 'scientific' }
      : {}),
  }).format(major);
}
/** Takes percentage points, not a ratio (75.58 -> 75.6%). */
export function formatPercentage(
  value: DisplayNumber,
  locale = displayLocale(),
) {
  const n = numeric(value);
  return n == null
    ? '—'
    : formatter(locale, {
        style: 'percent',
        maximumFractionDigits: adaptiveDigits(n, 1),
      }).format(n / 100);
}
