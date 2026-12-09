import {
  currencyDigits,
  formatMoneyMinor,
  formatQuantity,
} from '@/lib/number-format';
export {
  currencyDigits,
  formatQuantity,
  formatUnitCostMinor,
  formatPercentage,
} from '@/lib/number-format';
// Exact decimal shifting: inputs are not multiplied using binary floating point.
export function shiftDecimal(value: string, places: number) {
  // PostgreSQL may pad decimal strings with zeroes; removing only those
  // zeroes preserves the actual input value and allows exact conversion.
  value = value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  if (!/^-?\d{1,15}(\.\d{1,9})?$/.test(value))
    throw new Error('INVALID_NUMBER');
  const sign = value.startsWith('-') ? '-' : '';
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  const digits = whole + fraction;
  const decimal = whole.length + places;
  const shifted =
    decimal <= 0
      ? '0.' + '0'.repeat(-decimal) + digits
      : decimal >= digits.length
        ? digits + '0'.repeat(decimal - digits.length)
        : digits.slice(0, decimal) + '.' + digits.slice(decimal);
  return (
    sign +
    shifted
      .replace(/^0+(?=\d)/, '')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '')
  );
}
export const toMinor = (value: string, currency: string) =>
  shiftDecimal(value, currencyDigits(currency));
export const fromMinor = (value: string | number, currency: string) =>
  shiftDecimal(String(value), -currencyDigits(currency));
export function decimalDifference(a: string | number, b: string | number) {
  const integer = (v: string | number) => BigInt(shiftDecimal(String(v), 6));
  return shiftDecimal(String(integer(a) - integer(b)), -6);
}
// Convert display quantities using integer micro-units so fractional packs do
// not fail whole-piece validation because of floating-point multiplication.
export function previewBaseQuantity(
  quantity: string,
  factor: number,
  wholePieces: boolean,
): number | null {
  if (
    !/^\d{1,12}(\.\d{1,6})?$/.test(quantity) ||
    !Number.isSafeInteger(factor) ||
    factor < 1 ||
    factor > 1000000
  )
    return null;
  const scaled = BigInt(shiftDecimal(quantity, 6)) * BigInt(factor);
  if (
    scaled >= 100000000000000000n ||
    (wholePieces && scaled % 1000000n !== 0n)
  )
    return null;
  return wholePieces ? Number(scaled / 1000000n) : Number(scaled) / 1000000;
}
export const displayMoney = formatMoneyMinor;
const units: Record<
  string,
  { short: [string, string]; full: [string, string] }
> = {
  g: { short: ['g', 'جم'], full: ['gram', 'جرام'] },
  kg: { short: ['kg', 'كجم'], full: ['kilogram', 'كيلوجرام'] },
  ml: { short: ['ml', 'مل'], full: ['milliliter', 'ملليلتر'] },
  l: { short: ['L', 'لتر'], full: ['liter', 'لتر'] },
  piece: { short: ['piece', 'قطعة'], full: ['piece', 'قطعة'] },
};
export function unitLabel(
  unit: string,
  arabic: boolean,
  style: 'short' | 'full' = 'short',
) {
  return units[unit.toLowerCase()]?.[style][arabic ? 1 : 0] ?? unit;
}
export function unitScale(unit: string) {
  return unit === 'kg' || unit === 'l' ? 3 : 0;
}
export function formatInventoryQuantity(
  value: number | string,
  baseUnit: string,
  locale: string,
) {
  const arabic = locale.startsWith('ar');
  const larger = compatibleCountUnits(baseUnit)[1];
  const unit = larger && Math.abs(Number(value)) >= 1000 ? larger : baseUnit;
  const quantity = Number(value) / 10 ** unitScale(unit);
  const label =
    unit === 'piece' && !arabic && Math.abs(quantity) !== 1
      ? 'pieces'
      : unitLabel(unit, arabic);
  return `${formatQuantity(quantity, locale, unitScale(unit) + 6)} ${label}`;
}
export function compatibleCountUnits(unit: string) {
  return unit === 'g' ? ['g', 'kg'] : unit === 'ml' ? ['ml', 'l'] : [unit];
}
export function purchaseAmountPreview(
  value: string,
  currency: string,
): number | null {
  try {
    const minor = toMinor(value || '0', currency);
    if (!/^\d{1,12}(\.\d{1,6})?$/.test(minor)) return null;
    return Number(minor);
  } catch {
    return null;
  }
}

// Exact validation of the unformatted decimal inputs; the returned numbers
// are only estimates for presentation, never used in the purchase payload.
export function purchaseLinePreview(
  quantity: string,
  price: string,
  discount: string,
  tax: string,
  factor: string | number,
  baseUnit: string,
  currency: string,
) {
  try {
    const micros = (v: string) => {
      v = v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
      if (!/^\d{1,12}(\.\d{1,6})?$/.test(v)) throw new Error('INVALID_NUMBER');
      return BigInt(shiftDecimal(v, 6));
    };
    const q = micros(quantity),
      p = micros(toMinor(price, currency)),
      d = micros(toMinor(discount || '0', currency)),
      t = micros(toMinor(tax || '0', currency));
    const f = micros(String(factor));
    const subtotal = q * p,
      base = q * f;
    if (
      q <= 0n ||
      q >= 1000000000000n ||
      f <= 0n ||
      d * 1000000n > subtotal ||
      (baseUnit === 'piece' && base % 1000000000000n !== 0n)
    )
      return null;
    return {
      packages: Number(q) / 1e6,
      packagePriceMinor: Number(p) / 1e6,
      baseQuantity: Number(base) / 1e12,
      subtotalMinor: Number(subtotal) / 1e12,
      discountMinor: Number(d) / 1e6,
      taxMinor: Number(t) / 1e6,
      totalMinor: Number(subtotal - d * 1000000n + t * 1000000n) / 1e12,
    };
  } catch {
    return null;
  }
}
