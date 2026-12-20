import { useCopy } from '@/i18n/i18n-provider';
import { formatQuantity } from '@/lib/number-format';
import { UIButton } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { unitPrice } from '@/features/counter/model';
import { useMoney } from '@/i18n/use-money';
import { ShoppingBag, Trash2 } from 'lucide-react';

import type { Controller } from '@/features/counter/hooks/use-counter-order';
import { useI18n } from '@/i18n/i18n-provider';
import { CounterQuantityStepper } from './counter-quantity-stepper';
import { catalogLabel } from '@/i18n/catalog-label';
export function CounterCart({
  lines,
  payment,
  setPayment,
  canRecordVisa,
  busy,
  message,
  branchId,
  total,
  setQuantity,
  canPay,
  cartIssue,
  retryPending,
  validatingQuantity,
  lastOrderId,
  openLastReceipt,
  onPay,
}: Pick<
  Controller,
  | 'lines'
  | 'payment'
  | 'canRecordVisa'
  | 'setPayment'
  | 'busy'
  | 'message'
  | 'branchId'
  | 'total'
  | 'setQuantity'
  | 'canPay'
  | 'cartIssue'
  | 'retryPending'
  | 'validatingQuantity'
  | 'lastOrderId'
  | 'openLastReceipt'
> & { onPay: () => void }) {
  const tr = useCopy();
  const money = useMoney();
  const locked = busy || retryPending || validatingQuantity;

  const { t, language, isArabic } = useI18n();
  return (
    <aside className="flex min-w-0 flex-col rounded-2xl border border-bareeq-espresso/10 bg-bareeq-ivory shadow-sm md:min-h-0">
      <div className="flex shrink-0 items-center justify-between border-b border-bareeq-espresso/10 px-3 py-2">
        <div className="flex items-center gap-2">
          <ShoppingBag size={19} className="text-bareeq-burgundy" />
          <h2 className="!m-0 text-lg">{t('currentOrder')}</h2>
        </div>
        <StatusBadge tone="brand">
          {formatQuantity(
            lines.reduce((sum, line) => sum + line.quantity, 0),
            language,
          )}{' '}
          {t('items')}
        </StatusBadge>
      </div>
      <div className="min-h-0 flex-1 space-y-1 p-2 md:overflow-y-auto">
        {lines.map((line) => (
          <article
            className="rounded-xl border border-solid border-bareeq-espresso/10 bg-white px-2.5 pb-1 pt-2"
            key={line.key}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-sm font-semibold">
                  {catalogLabel(line.product, language)}
                </strong>
                <p className="m-0 text-xs text-bareeq-espresso/60">
                  {[
                    line.product.variants.find(
                      (variant) => variant.id === line.variantId,
                    )?.name,
                    ...line.product.modifiers
                      .filter((modifier) =>
                        line.modifierIds.includes(modifier.id),
                      )
                      .map((modifier) => modifier.name),
                  ]
                    .filter(Boolean)
                    .join(' · ') || t('standard')}
                </p>
              </div>
              <strong className="shrink-0 text-sm font-semibold">
                {tr(money(unitPrice(line) * line.quantity))}
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <UIButton
                tone="quiet"
                size="icon"
                className="group !size-11 !border-0 !bg-transparent !text-bareeq-espresso/65"
                aria-label={`${t('delete')} ${catalogLabel(line.product, language)}`}
                onClick={() => setQuantity(line.key, 0)}
                disabled={locked}
              >
                <span className="grid size-8 place-items-center rounded-lg bg-bareeq-cream/50 group-hover:bg-bareeq-blush/35 group-hover:text-bareeq-burgundy">
                  <Trash2 size={14} aria-hidden />
                </span>
              </UIButton>
              <CounterQuantityStepper
                name={catalogLabel(line.product, language)}
                quantity={line.quantity}
                onChange={(value) => setQuantity(line.key, value)}
                locked={locked}
              />
            </div>
          </article>
        ))}
        {!lines.length && (
          <div className="grid min-h-20 place-items-center text-center text-sm text-bareeq-espresso/55">
            {t('addToOrder')}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-bareeq-espresso/10 p-3">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-bareeq-espresso/55">
          {t('payment')} · {t('counterSale')}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <UIButton
            tone={payment === 'cash' ? 'primary' : 'secondary'}
            className="!rounded-xl"
            onClick={() => setPayment('cash')}
            disabled={locked}
          >
            {t('cash')}
          </UIButton>
          <UIButton
            tone={payment === 'card' ? 'primary' : 'secondary'}
            className="!rounded-xl"
            onClick={() => setPayment('card')}
            disabled={locked || !canRecordVisa}
          >
            {t('visa')}
          </UIButton>
        </div>
        <div className="mt-2 flex items-end justify-between">
          <span className="text-sm text-bareeq-espresso/65">{t('total')}</span>
          <strong className="text-2xl text-bareeq-burgundy">
            {tr(money(total))}
          </strong>
        </div>
        <UIButton
          className="mt-2 w-full !rounded-xl"
          disabled={!lines.length || !branchId || !canPay || validatingQuantity}
          loading={busy}
          onClick={onPay}
        >
          {retryPending ? (
            isArabic ? (
              'إعادة محاولة الطلب'
            ) : (
              'Retry order'
            )
          ) : (
            <>
              {tr('Pay')} {tr(money(total))}
            </>
          )}
        </UIButton>
        {lastOrderId && (
          <button
            className="button outline mt-1 w-full"
            onClick={openLastReceipt}
          >
            {isArabic ? 'إعادة طباعة آخر ريسيت' : 'Reprint last receipt'}
          </button>
        )}
        {(cartIssue || message) && (
          <div className="mt-1 max-h-20 overflow-y-auto" tabIndex={0}>
            {cartIssue && (
              <p
                className="mt-3 text-sm font-medium text-[#B42318]"
                role="alert"
              >
                {cartIssue}
              </p>
            )}
            {message && (
              <p
                className="mb-0 mt-3 text-center text-xs font-medium text-bareeq-espresso/70"
                role="status"
              >
                {tr(message)}
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
