import { useState } from 'react';
import { UIButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/modal';
import type { OfflineRegisterController } from './offline/use-offline-register';
import { CounterCart } from '@/features/counter/components/counter-cart';
import { CounterMenu } from '@/features/counter/components/counter-menu';
import { CounterProductOptions } from '@/features/counter/components/counter-product-options';
import { useCounterOrder } from '@/features/counter/hooks/use-counter-order';
import { useMoney } from '@/i18n/use-money';
import { useI18n } from '@/i18n/i18n-provider';
import { CounterReceipt } from './components/counter-receipt';
import type { CounterLine } from './model';
export function CounterOrder({
  userId,
  offline,
}: {
  userId?: string;
  offline?: OfflineRegisterController;
}) {
  const { isArabic } = useI18n();
  const money = useMoney();
  const controller = useCounterOrder(userId, offline);
  const [details, setDetails] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    lines: CounterLine[];
    payment: 'cash' | 'card';
    total: number;
  }>();
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  return (
    <section className="grid min-w-0 gap-3 md:h-[max(24rem,calc(100dvh-10rem))] md:grid-cols-[minmax(0,1fr)_clamp(17rem,26vw,23rem)]">
      {offline?.enabled && (
        <div className="col-span-full flex flex-wrap items-center gap-2 text-xs">
          <UIButton size="xs" tone="secondary" onClick={() => setDetails(true)}>
            {offline.syncing
              ? label('جاري المزامنة', 'Syncing')
              : offline.disconnected
                ? label('بدون إنترنت', 'Offline')
                : label('متصل', 'Online')}
            {' · '}
            {offline.pending} {label('بانتظار المزامنة', 'pending')}
            {offline.attention
              ? ' · ' +
                offline.attention +
                ' ' +
                label('تحتاج مراجعة', 'need attention')
              : ''}
          </UIButton>
        </div>
      )}
      <Dialog
        open={details}
        title={label('الطلبات على هذا الجهاز', 'Device orders')}
        onClose={() => setDetails(false)}
      >
        {!offline?.register && (
          <p className="text-xs" role="status">
            {label(
              'البيع بدون إنترنت غير متاح حاليًا.',
              'Offline selling is currently unavailable.',
            )}
          </p>
        )}
        <ul className="grid gap-2">
          {offline?.receipts
            .slice()
            .sort((a, b) => b.sale.createdAt - a.sale.createdAt)
            .map(({ sale, entry }) => (
              <li
                key={sale.transactionId}
                className="flex flex-wrap items-center justify-between gap-2 border-b p-2"
              >
                <bdi className="break-all text-xs">{sale.receiptReference}</bdi>
                <span className="text-xs">
                  {entry.state === 'synchronized'
                    ? label('تمت المزامنة', 'Synchronized')
                    : entry.state === 'requires_attention'
                      ? label('تحتاج مراجعة', 'Needs attention')
                      : label('بانتظار المزامنة', 'Pending')}
                </span>
                <UIButton
                  size="xs"
                  tone="secondary"
                  onClick={() => {
                    const device = offline?.register?.enrollment;
                    if (!device) return;
                    controller.setOfflineSnapshot({
                      sale,
                      branchName: device.branchName,
                      employeeName: device.employeeName,
                      currency: device.currency,
                    });
                    setDetails(false);
                  }}
                >
                  {label('عرض الإيصال', 'View receipt')}
                </UIButton>
              </li>
            ))}
        </ul>
      </Dialog>
      {offline?.enabled &&
        offline.connection === 'online' &&
        controller.needsOnlineRecovery() && (
          <div className="col-span-full">
            <UIButton
              size="xs"
              tone="secondary"
              loading={controller.busy}
              onClick={controller.recoverOnlineOrder}
            >
              {label('راجع الطلب السابق', 'Recover previous order')}
            </UIButton>
          </div>
        )}
      {controller.catalogStorageFailed && (
        <p role="status" className="col-span-full text-xs text-amber-800">
          {isArabic
            ? 'تعذّر حفظ المنيو على الجهاز.'
            : 'The catalog could not be saved on this device.'}
        </p>
      )}
      <CounterMenu {...controller} />

      <CounterCart
        {...controller}
        onPay={() => {
          if (controller.offlineMode)
            setConfirmation({
              lines: controller.lines,
              payment: controller.payment,
              total: controller.total,
            });
          else void controller.createOrder();
        }}
      />
      <Dialog
        open={!!confirmation}
        size="md"
        direction={isArabic ? 'rtl' : 'ltr'}
        title={label('تأكيد الدفع', 'Confirm payment')}
        onClose={() => setConfirmation(undefined)}
        footer={
          <>
            <UIButton
              tone="secondary"
              onClick={() => setConfirmation(undefined)}
            >
              {label('إلغاء', 'Cancel')}
            </UIButton>
            <UIButton
              disabled={
                !controller.canPay ||
                !controller.offlineMode ||
                controller.busy ||
                confirmation?.lines !== controller.lines ||
                confirmation?.payment !== controller.payment
              }
              onClick={() => {
                setConfirmation(undefined);
                void controller.createOrder(true);
              }}
            >
              {label(
                'تأكيد الدفع وحفظ الطلب',
                'Confirm payment and save order',
              )}
            </UIButton>
          </>
        }
      >
        <p>
          {confirmation?.payment === 'card'
            ? label(
                'أكّد أن جهاز الدفع وافق على عملية فيزا.',
                'Confirm that the card terminal approved the Visa payment.',
              )
            : label(
                'أكّد أنك استلمت المبلغ نقدًا.',
                'Confirm that you received the cash payment.',
              )}
        </p>
        {confirmation && <strong>{money(confirmation.total)}</strong>}
        {!controller.offlineMode && (
          <p role="status">
            {label(
              'عاد الاتصال. أغلق النافذة وأعد فتح الدفع.',
              'Connection restored. Close this dialog and reopen checkout.',
            )}
          </p>
        )}
      </Dialog>

      <CounterProductOptions {...controller} />
      <CounterReceipt
        orderId={controller.receiptOrderId}
        checkoutTracking={controller.checkoutTracking}
        offlineSnapshot={controller.offlineSnapshot}
        onClose={() => {
          controller.setOfflineSnapshot(undefined);
          controller.setReceiptOrderId(null);
        }}
      />
    </section>
  );
}
