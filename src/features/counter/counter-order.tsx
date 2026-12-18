import { useEffect, useState } from 'react';
import { UIButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/modal';
import {
  counterStore,
  type DeviceEnrollment,
} from './offline/register-storage';
import type { OfflineRegisterController } from './offline/use-offline-register';
import { CounterCart } from '@/features/counter/components/counter-cart';
import { CounterMenu } from '@/features/counter/components/counter-menu';
import { CounterProductOptions } from '@/features/counter/components/counter-product-options';
import { useCounterOrder } from '@/features/counter/hooks/use-counter-order';
import { useI18n } from '@/i18n/i18n-provider';
import { CounterReceipt } from './components/counter-receipt';
export function CounterOrder({
  userId,
  offline,
}: {
  userId?: string;
  offline?: OfflineRegisterController;
}) {
  const { isArabic } = useI18n();
  const controller = useCounterOrder(userId, offline);
  const [details, setDetails] = useState(false);
  const [enrollment, setEnrollment] = useState('');
  const [enrollmentError, setEnrollmentError] = useState('');
  const [installation, setInstallation] = useState('');
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  useEffect(() => {
    if (!details || !offline?.enabled) return;
    void counterStore<string>(['metadata'], 'readonly', (tx, finish) => {
      const query = tx.objectStore('metadata').get('installation-id');
      query.onsuccess = () => finish(query.result ?? '');
    })
      .then(setInstallation)
      .catch(() => {});
  }, [details, offline?.enabled]);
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
        {offline?.connection === 'online' && !offline.register && (
          <form
            className="grid gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              setEnrollmentError('');
              try {
                await offline.initialize(
                  JSON.parse(enrollment) as DeviceEnrollment,
                );
                setEnrollment('');
              } catch (error) {
                setEnrollmentError(
                  error instanceof Error ? error.message : 'Enrollment failed',
                );
              }
            }}
          >
            <p className="text-xs">
              {label('معرّف الجهاز', 'Installation ID')}:{' '}
              <bdi>{installation || '—'}</bdi>
            </p>
            <label className="grid gap-1">
              {label('بيانات تصريح الجهاز', 'Device enrollment details')}
              <textarea
                value={enrollment}
                onChange={(event) => setEnrollment(event.target.value)}
                required
                className="w-full rounded-lg border p-2 text-sm"
              />
            </label>
            <UIButton type="submit" size="sm">
              {label('تهيئة الجهاز', 'Initialize device')}
            </UIButton>
            {enrollmentError && <p role="alert">{enrollmentError}</p>}
          </form>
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

      <CounterCart {...controller} />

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
