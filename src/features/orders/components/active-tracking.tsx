import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useI18n } from '@/i18n/i18n-provider';
import Link from '@/router';
import { api } from '@/services/api';
import {
  getActiveTracking,
  trackingHref,
  updateActiveTracking,
  type ActiveTracking,
} from '@/lib/active-tracking';
import { preparationLabel, type PreparationStatus } from '../preparation';

export function ActiveOrderTracking() {
  const { isArabic } = useI18n();
  const l = (english: string, arabic: string) => (isArabic ? arabic : english);
  const [orders, setOrders] = useState<ActiveTracking[]>([]);
  useEffect(() => {
    const sync = () => setOrders(getActiveTracking());
    sync();
    window.addEventListener('bareeq:tracking', sync);
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('bareeq:tracking', sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);
  const results = useQueries({
    queries: orders.map(({ token }) => ({
      queryKey: ['public-order-tracking', token],
      queryFn: () =>
        api<{ number: number | string; status: PreparationStatus }>(
          'buzzer_track',
          { token },
        ),
      refetchInterval: 20000,
      refetchOnWindowFocus: 'always' as const,
      retry: false,
    })),
  });
  useEffect(() => {
    results.forEach(({ data, error }, index) => {
      if (
        data?.status === 'collected' ||
        data?.status === 'cancelled' ||
        (error as { code?: string } | null)?.code === 'NOT_FOUND'
      ) {
        updateActiveTracking(orders[index].token, false);
      }
    });
  }, [orders, results]);
  const active = orders.flatMap(({ token }, index) => {
    const order = results[index].data;
    return order?.status === 'preparing' || order?.status === 'ready'
      ? [{ token, ...order }]
      : [];
  });
  if (!active.length) return null;
  return (
    <aside
      aria-label={l('Order tracking', 'متابعة الطلب')}
      className="wrap py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        {active.map(({ token, number, status }) => (
          <Link
            key={token}
            href={trackingHref(token)}
            className="inline-flex min-h-10 items-center gap-2 rounded-full border border-bareeq-burgundy/20 bg-bareeq-cream px-3 text-sm text-bareeq-burgundy"
          >
            <Bell size={15} aria-hidden /> {l('Track your order', 'تابع طلبك')}{' '}
            <bdi>#{number}</bdi> · {preparationLabel(status, isArabic)}
          </Link>
        ))}
      </div>
    </aside>
  );
}
