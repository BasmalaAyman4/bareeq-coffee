import { Clock, ShoppingBag } from 'lucide-react';
import site from '@/data/site.json';
import { CartItems } from '@/features/checkout/components/cart-items';
import type { Controller } from '@/features/checkout/hooks/use-checkout';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { formatCurrency } from '@/lib/number-format';

export function OrderSummary({
  cart,
  lines,
  quantity,
  setQuote,
  quote,
  fulfillment,
  selectedZone,
  subtotal,
  canOrder,
  deliveryMinor,
  estimatedTotal,
}: Pick<
  Controller,
  | 'cart'
  | 'lines'
  | 'quantity'
  | 'setQuote'
  | 'quote'
  | 'fulfillment'
  | 'selectedZone'
  | 'subtotal'
  | 'canOrder'
  | 'deliveryMinor'
  | 'estimatedTotal'
>) {
  const tr = useCopy();
  const { isArabic } = useI18n();

  const itemCount = cart.reduce((n, l) => n + l.quantity, 0);
  const itemsMinor = quote?.items_minor ?? subtotal;
  const activeDeliveryMinor = quote?.delivery_minor ?? deliveryMinor;
  const totalMinor = quote?.total_minor ?? estimatedTotal;
  const currency = quote?.currency ?? site.currency;

  return (
    <aside className="grid min-w-0 grid-cols-1 gap-4 lg:sticky lg:top-6">
      <div className="rounded-[24px] border border-solid border-[#e8d9d0] bg-white p-4 shadow-[0_6px_24px_rgba(33,22,19,0.04)] sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShoppingBag
              size={18}
              className="hidden text-bareeq-burgundy lg:block"
              aria-hidden="true"
            />
            <h2 className="m-0 text-base font-bold text-bareeq-wine lg:text-lg">
              <span className="lg:hidden">
                {isArabic ? 'المنتجات' : 'Items'}
              </span>
              <span className="hidden lg:inline">
                {isArabic ? 'ملخص الطلب' : 'Order summary'}
              </span>
            </h2>
          </div>
          <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-[#fbf0ee] px-2.5 py-0.5 text-xs font-bold text-bareeq-burgundy">
            {itemCount}
          </span>
        </div>

        <CartItems lines={lines} quantity={quantity} setQuote={setQuote} />

        <dl className="m-0 mt-3 grid gap-2 border-0 border-t border-solid border-[#f1e5de] pt-3 text-sm">
          <div className="flex items-center justify-between gap-4 text-[#6f5349]">
            <dt>{isArabic ? 'الإجمالي الفرعي' : 'Subtotal'}</dt>
            <dd className="m-0 font-semibold text-bareeq-wine">
              <bdi dir="ltr">
                {formatCurrency(itemsMinor / 100, currency, 'en')}
              </bdi>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 text-[#6f5349]">
            <dt>{isArabic ? 'رسوم التوصيل' : 'Delivery fee'}</dt>
            <dd className="m-0 font-semibold text-bareeq-wine">
              <bdi dir="ltr">
                {fulfillment === 'delivery' && !selectedZone && !quote
                  ? '—'
                  : formatCurrency(activeDeliveryMinor / 100, currency, 'en')}
              </bdi>
            </dd>
          </div>
          <div className="mt-1 flex items-center justify-between gap-4 rounded-xl bg-[#fbf0ee] px-3.5 py-2.5">
            <dt className="font-bold text-bareeq-wine">
              {isArabic ? 'الإجمالي' : 'Total'}
            </dt>
            <dd className="m-0 text-base font-extrabold text-bareeq-burgundy">
              <bdi dir="ltr">
                {formatCurrency(totalMinor / 100, currency, 'en')}
              </bdi>
            </dd>
          </div>
        </dl>

        {!canOrder && (
          <p
            role="alert"
            className="mt-3 rounded-xl bg-[#fdf2f2] px-3 py-2 text-xs font-medium text-[#9f232b]"
          >
            {tr('Remove unavailable items or choose their required size.')}
          </p>
        )}
      </div>

      <div className="hidden items-center justify-between gap-3 rounded-[20px] border border-solid border-[#e8d9d0] bg-white px-5 py-3.5 shadow-[0_4px_16px_rgba(33,22,19,0.03)] lg:flex">
        <div>
          <p className="m-0 text-xs font-medium text-[#7a5d52]">
            {isArabic ? 'الوقت المتوقع للتحضير' : 'Estimated prep time'}
          </p>
          <p className="m-0 mt-0.5 text-base font-bold text-bareeq-wine">
            {isArabic ? '10 – 15 دقيقة' : '10 – 15 mins'}
          </p>
        </div>
        <span className="grid size-11 place-items-center rounded-full bg-[#fbf0ee] text-bareeq-burgundy">
          <Clock size={20} strokeWidth={1.85} aria-hidden="true" />
        </span>
      </div>
    </aside>
  );
}
