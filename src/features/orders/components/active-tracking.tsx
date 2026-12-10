import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useI18n } from '@/i18n/i18n-provider';
import Link, { basePath, navigate } from '@/router';
import { api } from '@/services/api';
import { UIButton } from '@/components/ui/button';
import {
  getActiveTracking,
  tokenFromOrderLink,
  trackingHref,
  updateActiveTracking,
  type ActiveTracking,
} from '@/lib/active-tracking';
import { preparationLabel, type PreparationStatus } from '../preparation';

export function ActiveOrderTracking() {
  const { isArabic } = useI18n();
  const l = (english: string, arabic: string) => (isArabic ? arabic : english);
  const [orders, setOrders] = useState<ActiveTracking[]>([]);
  const [standalone, setStandalone] = useState(false);
  const [entering, setEntering] = useState(false);
  const [link, setLink] = useState('');
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    const sync = () => setOrders(getActiveTracking());
    sync();
    setStandalone(
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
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
  if (!active.length && !standalone) return null;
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
        {standalone && (
          <UIButton
            size="sm"
            tone="quiet"
            aria-expanded={entering}
            onClick={() => setEntering(!entering)}
          >
            {l('Open order link', 'افتح رابط طلب')}
          </UIButton>
        )}
      </div>
      {entering && (
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const token = tokenFromOrderLink(
              link,
              location.origin + basePath() + '/',
            );
            if (!token) {
              setInvalid(true);
              return;
            }
            navigate(trackingHref(token));
          }}
        >
          <input
            type="text"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            value={link}
            maxLength={2048}
            onChange={(event) => {
              setLink(event.target.value);
              setInvalid(false);
            }}
            placeholder={l('Paste your order link', 'الصق رابط طلبك')}
            aria-label={l('Paste your order link', 'الصق رابط طلبك')}
            aria-invalid={invalid}
            className="min-h-9 w-full min-w-0 rounded border bg-white px-2 text-sm sm:max-w-xs"
          />
          <UIButton type="submit" size="sm">
            {l('Open order', 'افتح الطلب')}
          </UIButton>
          {invalid && (
            <p role="alert" className="basis-full text-sm">
              {l(
                'Paste a valid Bareeq order link.',
                'الصق رابط طلب صالح من بريق.',
              )}
            </p>
          )}
        </form>
      )}
    </aside>
  );
}
