import { useCallback } from 'react';
import { useI18n } from './i18n-provider';
import { money } from '@/lib/money';
import type { DisplayNumber } from '@/lib/number-format';

export function useMoney(currency?: string) {
  const { language } = useI18n();
  return useCallback(
    (minor: DisplayNumber, recordCurrency?: string) =>
      money(minor, recordCurrency ?? currency, language),
    [currency, language],
  );
}
