import { currencyDigits } from './number-format';

export type NumericRule =
  | {
      kind: 'quantity';
      unit?: string;
      baseUnit?: string;
      factor?: number | string;
      inputPrecision?: number;
      allowZero?: boolean;
      signed?: boolean;
    }
  | { kind: 'integer'; allowZero?: boolean; signed?: boolean }
  | {
      kind: 'money';
      currency: string;
      allowZero?: boolean;
      fractionalMinor?: boolean;
    };

function whole(rule: NumericRule) {
  return (
    rule.kind === 'integer' ||
    (rule.kind === 'quantity' &&
      (rule.unit === 'piece' ||
        (rule.baseUnit === 'piece' && Number(rule.factor ?? 1) === 1)))
  );
}
function precision(rule: NumericRule) {
  return whole(rule)
    ? 0
    : rule.kind === 'money'
      ? currencyDigits(rule.currency) + (rule.fractionalMinor ? 6 : 0)
      : rule.kind === 'quantity'
        ? (rule.inputPrecision ?? 6)
        : 6;
}
export function numericAttributes(rule: NumericRule) {
  const signed = rule.kind !== 'money' && rule.signed;
  return {
    min: signed
      ? undefined
      : rule.allowZero
        ? 0
        : whole(rule)
          ? 1
          : 10 ** -precision(rule),
    step: whole(rule) ? 1 : 'any',
    inputMode: whole(rule) ? ('numeric' as const) : ('decimal' as const),
  };
}
function scaledDecimal(value: string, digits = 6) {
  const [integer, fraction = ''] = value.split('.');
  return (
    BigInt(integer || '0') * 10n ** BigInt(digits) +
    BigInt(fraction.padEnd(digits, '0'))
  );
}
export function validateNumericValue(
  value: string,
  rule: NumericRule,
  options: {
    required?: boolean;
    min?: number | string;
    max?: number | string;
    badInput?: boolean;
  } = {},
) {
  if (options.badInput) return 'number';
  if (!value) return options.required ? 'required' : null;
  if (!/^-?\d{1,12}(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)))
    return 'number';
  const n = Number(value);
  const signed = rule.kind !== 'money' && rule.signed;
  if (!signed && n < 0) return 'nonnegative';
  if (!rule.allowZero && n === 0) return 'positive';
  if (whole(rule) && !Number.isInteger(n)) return 'integer';
  const rawFraction = value.split('.')[1] ?? '';
  const fraction = rawFraction.replace(/0+$/, '');
  if (
    fraction.length > precision(rule) ||
    (rule.kind === 'quantity' &&
      rawFraction.length > (rule.inputPrecision ?? 6))
  )
    return 'precision';
  if (rule.kind === 'quantity' && rule.factor != null && !whole(rule)) {
    const factor = String(rule.factor ?? 1)
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
    if (!/^\d+(?:\.\d{1,6})?$/.test(factor) || Number(factor) <= 0)
      return 'number';
    const normalized = value
      .replace(/^-/, '')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
    const scale = 10n ** BigInt(precision(rule));
    const base =
      scaledDecimal(normalized, precision(rule)) * scaledDecimal(factor);
    if (rule.baseUnit === 'piece' && base % (scale * 1000000n) !== 0n)
      return 'pieces';
    if (base % scale !== 0n) return 'conversionPrecision';
  }
  const min = options.min ?? numericAttributes(rule).min;
  if (min != null && n < Number(min)) return 'min';
  if (options.max != null && n > Number(options.max)) return 'max';
  return null;
}
export function numericValidationMessage(
  error: ReturnType<typeof validateNumericValue>,
  rule: NumericRule,
  arabic: boolean,
  min?: number | string,
  max?: number | string,
) {
  if (!error) return '';
  const digits = precision(rule);
  const messages: Record<string, [string, string]> = {
    required: ['Enter a value.', 'أدخل قيمة.'],
    number: ['Enter a valid number.', 'أدخل رقمًا صالحًا.'],
    nonnegative: [
      'Negative values are not allowed.',
      'القيم السالبة غير مسموح بها.',
    ],
    positive: ['Enter a value greater than zero.', 'أدخل قيمة أكبر من الصفر.'],
    integer: ['Enter a whole number.', 'أدخل عددًا صحيحًا.'],
    precision: [
      `Use at most ${digits} decimal places.`,
      `استخدم حتى ${digits} منازل عشرية.`,
    ],
    pieces: [
      'The converted quantity must be a whole number of pieces.',
      'يجب أن تكون الكمية بعد التحويل عددًا صحيحًا من القطع.',
    ],
    conversionPrecision: [
      'The converted quantity must have at most 6 decimal places.',
      'يجب ألا تتجاوز الكمية بعد التحويل 6 منازل عشرية.',
    ],
    min: [
      `Enter at least ${min ?? numericAttributes(rule).min}.`,
      `أدخل قيمة لا تقل عن ${min ?? numericAttributes(rule).min}.`,
    ],
    max: [`Enter at most ${max}.`, `أدخل قيمة لا تزيد عن ${max}.`],
  };
  return messages[error][arabic ? 1 : 0];
}
