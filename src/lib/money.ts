import site from '@/data/site.json';
import { formatMoneyMinor, type DisplayNumber } from './number-format';
export const money = (
  minor: DisplayNumber,
  currency = site.currency,
  locale?: string,
) => formatMoneyMinor(minor, currency, locale);
