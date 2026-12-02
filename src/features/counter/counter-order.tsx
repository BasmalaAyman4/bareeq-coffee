import { CounterCart } from '@/features/counter/components/counter-cart';
import { CounterMenu } from '@/features/counter/components/counter-menu';
import { CounterProductOptions } from '@/features/counter/components/counter-product-options';
import { useCounterOrder } from '@/features/counter/hooks/use-counter-order';
import { CounterReceipt } from './components/counter-receipt';
import { useI18n } from '@/i18n/i18n-provider';
export function CounterOrder() {
  const controller = useCounterOrder();
  const { isArabic } = useI18n();
  return (
    <section className="grid min-h-[calc(100vh-15rem)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
      <CounterMenu {...controller} />

      <CounterCart {...controller} />

      <CounterProductOptions {...controller} />
      {controller.lastOrderId && (
        <button
          className="button outline"
          onClick={() => controller.setReceiptOrderId(controller.lastOrderId)}
        >
          {isArabic ? 'إعادة طباعة آخر ريسيت' : 'Reprint last receipt'}
        </button>
      )}
      <CounterReceipt
        orderId={controller.receiptOrderId}
        onClose={() => controller.setReceiptOrderId(null)}
      />
    </section>
  );
}
