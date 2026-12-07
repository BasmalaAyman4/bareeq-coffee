import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { CartItems } from '@/features/checkout/components/cart-items';
import { CheckoutForm } from '@/features/checkout/components/checkout-form';
import { OrderConfirmation } from '@/features/checkout/components/order-confirmation';
import { OrderSummary } from '@/features/checkout/components/order-summary';
import { ResumeOrder } from '@/features/checkout/components/resume-order';
import { useCheckout } from '@/features/checkout/hooks/use-checkout';
import Link from '@/router';
import { ArrowUpRight, ShoppingBag } from 'lucide-react';
export function CartPage({
  checkout = false,
  staff = false,
}: {
  checkout?: boolean;
  staff?: boolean;
}) {
  const tr = useCopy();
  const { isArabic } = useI18n();

  const controller = useCheckout({ checkout, staff });
  const { cart, order, pending, error, busy } = controller;
  return (
    <div className="wrap page-content">
      <div className="page-heading">
        <p className="eyebrow">
          {staff
            ? tr('Counter order')
            : checkout
              ? tr('Checkout')
              : tr('Your bag')}
        </p>
        <h1>
          {order
            ? tr('Your Bareeq order.')
            : checkout
              ? tr('One step closer.')
              : tr('Your Bareeq order.')}
        </h1>
      </div>
      {error && !order && (
        <p className="backend-notice" role="alert">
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
        <div className="cart-layout">
          <div>
            <CartItems {...controller} />
            {staff && <CheckoutForm {...controller} />}
            {checkout && !staff && (
              <p className="backend-notice" role="status">
                {isArabic
                  ? 'الطلبات عبر الموقع متوقفة مؤقتًا. يمكنك زيارة الفرع، ولن تُقبل أي مدفوعات جديدة عبر الموقع.'
                  : 'Online ordering is temporarily paused. Please visit our branch. No new online payments will be accepted.'}
              </p>
            )}
          </div>
          <OrderSummary {...controller} />
        </div>
      )}
    </div>
  );
}
