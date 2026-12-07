import site from '@/data/site.json';
import { formatCurrency } from '@/lib/number-format';
export function price(value: number | null, locale?: string) {
  if (value === null) return 'Confirm with café';
  return formatCurrency(value, site.currency, locale);
}
