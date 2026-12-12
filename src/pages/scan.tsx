import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from '@/router';
import { trackingRoute } from '@/lib/tracking-route';
import { QrScanner } from '@/features/orders/components/qr-scanner';
import { useI18n } from '@/i18n/i18n-provider';
import { getActiveTracking, scanTrackingHref } from '@/lib/active-tracking';
import { OrderTracking } from './order-tracking';

function observeLocation(update: () => void) {
  window.addEventListener('popstate', update);
  window.addEventListener('hashchange', update);
  return () => {
    window.removeEventListener('popstate', update);
    window.removeEventListener('hashchange', update);
  };
}

export function ScanPage({ direct = false }: { direct?: boolean }) {
  const { isArabic } = useI18n();
  const locationKey = useSyncExternalStore(
    observeLocation,
    () =>
      window.location.pathname + window.location.search + window.location.hash,
    () => '',
  );
  const [orders, setOrders] = useState<ReturnType<
    typeof getActiveTracking
  > | null>(null);
  const [selected, setSelected] = useState<string | undefined>();
  const url = new URL(locationKey || '/scan/', 'https://scan.invalid');
  const hashToken = url.hash.slice(1);
  const explicitToken =
    (direct ? trackingRoute(url.pathname)?.[2] : null) ??
    (/^[a-f0-9]{64}$/.test(hashToken) ? hashToken : null);
  const cameraMode = ['camera', 'scannerDebug'].some(
    (param) => url.searchParams.get(param) === '1',
  );

  useEffect(() => {
    const sync = () => setOrders(getActiveTracking());
    sync();
    window.addEventListener('bareeq:tracking', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('bareeq:tracking', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!direct && !cameraMode && orders?.length) {
      setSelected((current) => current ?? orders[0].token);
    }
  }, [direct, cameraMode, orders]);

  if (!direct && cameraMode) return <QrScanner />;
  // Resolve storage before mounting the scanner so returning customers never
  // briefly acquire the camera while an active order is being restored.
  const token = explicitToken ?? selected;
  if (!direct && !token && (!orders || orders.length > 0)) return null;
  if (!direct && !token) return <QrScanner />;
  return (
    <>
      <OrderTracking
        key={direct ? locationKey : token}
        storedToken={direct ? undefined : token}
      />
      {!!orders?.some((order) => order.token !== token) && (
        <nav
          aria-label={isArabic ? 'طلباتك النشطة' : 'Your active orders'}
          className="mx-auto flex max-w-[420px] flex-wrap justify-center gap-2 px-4 pb-4"
        >
          {orders
            .filter((order) => order.token !== token)
            .map((order, index) => (
              <Link
                key={order.token}
                href={scanTrackingHref(order.token)}
                className="inline-flex min-h-9 items-center rounded-full border border-solid border-bareeq-burgundy/20 px-3 text-xs font-semibold text-bareeq-burgundy"
              >
                {isArabic ? 'تابع طلب' : 'Track order'}{' '}
                <bdi className="ms-1">
                  {order.number ? '#' + order.number : index + 1}
                </bdi>
              </Link>
            ))}
        </nav>
      )}
    </>
  );
}
