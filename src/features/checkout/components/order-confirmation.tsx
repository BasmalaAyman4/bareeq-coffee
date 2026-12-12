import { Dialog } from '@/components/ui/modal';
import { OrderAmounts } from '@/features/orders/components/order-amounts';
import { useI18n } from '@/i18n/i18n-provider';
import type { Controller } from '@/features/checkout/hooks/use-checkout';

export function OrderConfirmation(c: Controller) {
  const { isArabic } = useI18n();
  const label = (en: string, ar: string) => (isArabic ? ar : en);
  const sending = c.busy && !c.confirmationOpen;
  const close = c.dismissConfirmation;
  const message = !c.order
    ? ''
    : c.order.status === 'payment_rejected'
      ? label(
          'We could not confirm your transfer. Contact support before making another payment.',
          'لم نتمكن من تأكيد التحويل. تواصل مع الدعم قبل إجراء أي تحويل آخر.',
        )
      : c.order.status === 'cancelled'
        ? label(
            'This order was cancelled. Contact support if you already paid.',
            'تم إلغاء هذا الطلب. تواصل مع الدعم إذا كنت قد دفعت بالفعل.',
          )
        : ['awaiting_receipt', 'awaiting_payment_verification'].includes(
              c.order.status,
            )
          ? label(
              'This is an older order with unconfirmed payment. Contact the branch for help.',
              'هذا طلب سابق لم يتم تأكيد دفعه. تواصل مع الفرع للمساعدة.',
            )
          : c.order.payment_method === 'instapay' &&
              c.order.payment_collection_mode === 'on_delivery'
            ? c.order.fulfillment === 'delivery'
              ? label(
                  'Your order was sent to the cashier. Pay via InstaPay when it arrives.',
                  'تم إرسال طلبك للكاشير. ادفع بإنستا باي عند وصوله.',
                )
              : label(
                  'Your order was sent to the cashier. Pay via InstaPay when you collect it.',
                  'تم إرسال طلبك للكاشير. ادفع بإنستا باي عند الاستلام.',
                )
            : c.order.fulfillment === 'delivery'
              ? label(
                  'Your order has been sent to the cashier. Please pay on delivery.',
                  'تم إرسال طلبك للكاشير. الدفع عند التوصيل.',
                )
              : label(
                  'Your order has been sent to the cashier. Please pay at the café.',
                  'تم إرسال طلبك للكاشير. الدفع في الكافيه.',
                );

  return (
    <Dialog
      open={sending || c.confirmationOpen}
      dismissible={!c.busy}
      onClose={close}
      title={
        sending
          ? label('Sending your order…', 'جاري إرسال طلبك…')
          : label(
              `Thank you — order #${c.order?.number}`,
              `شكرًا لك — الطلب #${c.order?.number}`,
            )
      }
    >
      {sending ? (
        <p role="status">
          {label(
            'Please wait while we save your order.',
            'لحظات، بنحفظ طلبك والإيصال.',
          )}
        </p>
      ) : (
        c.order && (
          <>
            <p className="eyebrow">
              {label('Keep your order number', 'احتفظ برقم طلبك')}
            </p>
            <strong className="block text-4xl text-bareeq-burgundy">
              #{c.order.number}
            </strong>
            <OrderAmounts
              itemsMinor={c.order.total_minor - (c.order.delivery_minor ?? 0)}
              deliveryMinor={c.order.delivery_minor ?? 0}
              totalMinor={c.order.total_minor}
            />
            {c.order.delivery_address && (
              <p className="whitespace-pre-wrap">
                {label('Delivery address: ', 'عنوان التوصيل: ')}
                {c.order.delivery_address}
              </p>
            )}
            <p>{message}</p>
            <p>
              {label(
                'Need help with your order? Call ',
                'لأي استفسار عن طلبك، اتصل على ',
              )}
              <a className="underline" href="tel:01018652532" dir="ltr">
                01018652532
              </a>
              {label(
                ` and mention order #${c.order.number}.`,
                ` واذكر رقم الطلب #${c.order.number}.`,
              )}
            </p>
            <button className="button" onClick={close}>
              {label('Done', 'تمام')}
            </button>
          </>
        )
      )}
    </Dialog>
  );
}
