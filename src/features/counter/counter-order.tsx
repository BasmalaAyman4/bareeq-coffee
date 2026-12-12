import { CounterCart } from '@/features/counter/components/counter-cart';
import { CounterMenu } from '@/features/counter/components/counter-menu';
import { CounterProductOptions } from '@/features/counter/components/counter-product-options';
import { useCounterOrder } from '@/features/counter/hooks/use-counter-order';
import { CounterReceipt } from './components/counter-receipt';
export function CounterOrder() {
  const controller = useCounterOrder();
  return (
    <section className="grid min-w-0 gap-3 md:h-[max(24rem,calc(100dvh-10rem))] md:grid-cols-[minmax(0,1fr)_clamp(17rem,26vw,23rem)]">
      <CounterMenu {...controller} />

      <CounterCart {...controller} />

      <CounterProductOptions {...controller} />
      <CounterReceipt
        orderId={controller.receiptOrderId}
        checkoutTracking={controller.checkoutTracking}
        onClose={() => controller.setReceiptOrderId(null)}
      />
    </section>
  );
}
