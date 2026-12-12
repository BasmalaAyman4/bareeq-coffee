import { Minus, Plus, Trash2, X } from 'lucide-react';
import site from '@/data/site.json';
import { Picture } from '@/features/catalog/components/product-image';
import type { Controller } from '@/features/checkout/hooks/use-checkout';
import { catalogLabel } from '@/i18n/catalog-label';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { formatCurrency } from '@/lib/number-format';

export function CartItems({
  quantity,
  setQuote,
  lines,
}: Pick<Controller, 'quantity' | 'setQuote' | 'lines'>) {
  const tr = useCopy();
  const { language, isArabic } = useI18n();

  return (
    <div className="grid min-w-0 grid-cols-1">
      {lines.map((l) => {
        const variantName =
          l.product?.variants.find((v) => v.id === l.variant_id)?.name ?? '';
        const modifierNames =
          l.product?.modifiers
            .filter((m) => l.modifier_ids.includes(m.id))
            .map((m) => catalogLabel(m, language))
            .join(', ') ?? '';
        const unitMinor =
          (l.product?.variants.find((v) => v.id === l.variant_id)
            ?.price_minor ??
            l.product?.price_minor ??
            0) +
          (l.product?.modifiers
            .filter((m) => l.modifier_ids.includes(m.id))
            .reduce((sum, m) => sum + m.price_minor, 0) ?? 0);
        const lineMinor = unitMinor * l.quantity;

        return (
          <article
            key={l.key}
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-[#f1e5de] py-3.5 first:pt-1 last:border-b-0 last:pb-1 sm:flex-nowrap sm:gap-3"
          >
            <div className="flex min-w-0 flex-1 basis-32 items-center gap-2 sm:gap-3">
              {l.product && (
                <div className="size-14 shrink-0 overflow-hidden rounded-xl border border-solid border-[#efe3dc] bg-[#f4ece4] [&_img]:size-full [&_img]:object-cover">
                  <Picture product={l.product} />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="m-0 truncate text-sm font-bold leading-snug text-bareeq-wine">
                  {l.product
                    ? catalogLabel(l.product, language)
                    : tr('Unavailable item')}
                </h3>
                {(variantName || modifierNames) && (
                  <p className="m-0 mt-0.5 truncate text-[11.5px] text-[#7a5d52]">
                    {variantName ? tr(variantName) : ''}
                    {variantName && modifierNames ? ' · ' : ''}
                    {modifierNames}
                  </p>
                )}
                <p className="m-0 mt-1 text-xs font-bold text-bareeq-burgundy">
                  <bdi dir="ltr">
                    {formatCurrency(lineMinor / 100, site.currency, 'en')}
                  </bdi>
                </p>
              </div>
            </div>

            <div className="ms-auto flex shrink-0 items-center gap-2">
              <div
                className="inline-flex items-center rounded-full border border-solid border-[#e6d7ce] bg-[#fffcf8] px-1 py-0.5"
                role="group"
                aria-label={isArabic ? 'تعديل الكمية' : 'Adjust item quantity'}
              >
                <button
                  type="button"
                  aria-label={tr('Decrease')}
                  onClick={() => {
                    quantity(l.key, l.quantity - 1);
                    setQuote(null);
                  }}
                  className="grid size-7 place-items-center rounded-full border-0 bg-transparent text-bareeq-wine transition hover:bg-[#f3e5dd]"
                >
                  <Minus size={13} strokeWidth={2.2} aria-hidden="true" />
                </button>
                <span className="min-w-[22px] text-center text-xs font-bold text-bareeq-wine">
                  {l.quantity}
                </span>
                <button
                  type="button"
                  aria-label={tr('Increase')}
                  onClick={() => {
                    quantity(l.key, l.quantity + 1);
                    setQuote(null);
                  }}
                  className="grid size-7 place-items-center rounded-full border-0 bg-transparent text-bareeq-wine transition hover:bg-[#f3e5dd]"
                >
                  <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                aria-label={tr('Remove')}
                onClick={() => {
                  quantity(l.key, 0);
                  setQuote(null);
                }}
                className="grid size-8 place-items-center rounded-full border-0 bg-transparent text-[#8a6e63] transition hover:bg-[#f8e7e4] hover:text-bareeq-burgundy"
              >
                <Trash2 size={15} className="lg:hidden" aria-hidden="true" />
                <X size={15} className="hidden lg:block" aria-hidden="true" />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
