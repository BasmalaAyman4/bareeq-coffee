import { ArrowLeft, ArrowRight, ArrowUpRight, ShoppingBag } from 'lucide-react';
import { CheckoutForm } from '@/features/checkout/components/checkout-form';
import { OrderConfirmation } from '@/features/checkout/components/order-confirmation';
import { OrderSummary } from '@/features/checkout/components/order-summary';
import { ResumeOrder } from '@/features/checkout/components/resume-order';
import { useCheckout } from '@/features/checkout/hooks/use-checkout';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import Link from '@/router';

export function CartPage({
  checkout = false,
  staff = false,
}: {
  checkout?: boolean;
  staff?: boolean;
}) {
  const tr = useCopy();
  const { isArabic } = useI18n();
  const l = (en: string, ar: string) => (isArabic ? ar : en);

  const controller = useCheckout({ checkout, staff });
  const { cart, order, pending, error, busy } = controller;

  return (
    <div className="wrap page-content pb-10 pt-2 sm:pt-4">
      <div className="mb-4 flex items-center justify-between gap-3 lg:mb-6">
        <Link
          href="/menu"
          aria-label={l('Back to menu', 'العودة إلى القائمة')}
          className="grid size-10 place-items-center rounded-full text-bareeq-wine transition hover:bg-[#f5ebdd] lg:hidden"
        >
          {isArabic ? (
            <ArrowRight size={20} strokeWidth={2} aria-hidden="true" />
          ) : (
            <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
          )}
        </Link>
        <h1 className="m-0 text-xl font-bold text-bareeq-wine lg:text-3xl">
          {staff ? tr('Counter order') : l('Checkout', 'إتمام الطلب')}
        </h1>
        <span className="size-10 lg:hidden" aria-hidden="true" />
      </div>

      {error && !order && (
        <p
          role="alert"
          className="mb-4 rounded-2xl border border-solid border-[#741f28]/25 bg-[#fdf2f2] px-4 py-3 text-sm font-medium text-[#8b1e24]"
        >
          {tr(error.replaceAll('_', ' '))}
        </p>
      )}

      {pending && !order && !busy ? (
        <ResumeOrder {...controller} />
      ) : order || (busy && pending) ? (
        <OrderConfirmation {...controller} />
      ) : !cart.length ? (
        <div className="empty-state">
          <ShoppingBag size={44} />
          <h2>{tr('A little empty, a lot of possibilities.')}</h2>
          <Link className="button" href="/menu">
            {tr('Explore the menu')}
            <ArrowUpRight size={18} />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)] lg:gap-7">
          <div className="lg:order-2">
            <OrderSummary {...controller} />
          </div>
          <div className="lg:order-1">
            <CheckoutForm {...controller} />
          </div>
        </div>
      )}
    </div>
  );
}
