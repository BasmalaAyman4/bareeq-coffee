import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/ui/page-header';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { UIButton } from '@/components/ui/button';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { useMoney } from '@/i18n/use-money';
import { formatQuantity } from '@/lib/number-format';
import { api } from '@/services/api';
import { paymentStatus } from '../order-display';
import {
  preparationLabel,
  preparationTone,
  type PreparationStatus,
} from '../preparation';
import type { DashboardController } from '@/features/dashboard/hooks/use-dashboard';

const filters = ['preparing', 'ready', 'collected'] as const;
const types = ['dine_in', 'takeaway', 'counter'] as const;

export function ActiveOrders({
  identity,
  setSelected,
}: Pick<DashboardController, 'identity' | 'setSelected'>) {
  const { isArabic, language } = useI18n();
  const tr = useCopy();
  const money = useMoney();
  const client = useQueryClient();
  const l = (en: string, ar: string) => (isArabic ? ar : en);
  const [status, setStatus] = useState('active');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(Date.now);
  const lock = useRef(new Set<string>());
  const [busy, setBusy] = useState<string[]>([]);
  const [error, setError] = useState('');
  const orders = useQuery({
    queryKey: ['buzzer-queue', identity.data?.user],
    queryFn: () => api<DashboardController['permittedOrders']>('buzzer_queue'),
    enabled: !!identity.data?.user,
    refetchInterval: 15000,
  });
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const typeLabels = {
    dine_in: l('Dine-in', 'داخل المقهى'),
    takeaway: l('Takeaway', 'سفري'),
    counter: l('Counter pickup', 'استلام من الكاونتر'),
  };
  const available = orders.data ?? [];
  const displayed = available.filter(
    (order) =>
      (status === 'active'
        ? ['preparing', 'ready'].includes(order.preparation_status)
        : status === order.preparation_status) &&
      (!type || order.fulfillment === type) &&
      String(order.number).includes(search.trim().replace(/^#/, '')),
  );
  async function advance(id: string, next: 'ready' | 'collected') {
    if (lock.current.has(id)) return;
    lock.current.add(id);
    setBusy([...lock.current]);
    setError('');
    try {
      await api('buzzer_transition', { order_id: id, next });
      await Promise.all([
        client.invalidateQueries({ queryKey: ['orders'] }),
        client.invalidateQueries({ queryKey: ['buzzer-queue'] }),
      ]);
    } catch {
      setError(
        l(
          'Could not update the order. Refresh the queue and try again.',
          'تعذّر تحديث الطلب. حدّث قائمة الطلبات وحاول مرة أخرى.',
        ),
      );
    } finally {
      lock.current.delete(id);
      setBusy([...lock.current]);
    }
  }

  return (
    <section className="grid gap-4">
      <PageHeader
        icon="clipboardList"
        title={l('Active Orders', 'الطلبات الحالية')}
      />
      <div className="grid grid-cols-3 gap-2">
        {filters.map((value) => (
          <UIButton
            key={value}
            tone={status === value ? 'primary' : 'secondary'}
            className="!h-auto min-h-12 !whitespace-normal"
            onClick={() => setStatus(status === value ? 'active' : value)}
          >
            {preparationLabel(value, isArabic)} ·{' '}
            {
              available.filter((order) => order.preparation_status === value)
                .length
            }
          </UIButton>
        ))}
      </div>
      <FilterBar searchFilters={2}>
        <SearchInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={l('Search by order number', 'ابحث برقم الطلب')}
        />
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label={l('Preparation status', 'حالة التحضير')}
        >
          <option value="active">
            {l('Preparing and ready', 'قيد التحضير وجاهز')}
          </option>
          {filters.map((value) => (
            <option key={value} value={value}>
              {preparationLabel(value, isArabic)}
            </option>
          ))}
        </Select>
        <Select
          value={type}
          onChange={(event) => setType(event.target.value)}
          aria-label={l('Order type', 'نوع الطلب')}
        >
          <option value="">{l('All order types', 'كل أنواع الطلبات')}</option>
          {types.map((value) => (
            <option key={value} value={value}>
              {typeLabels[value]}
            </option>
          ))}
        </Select>
      </FilterBar>
      {(error || orders.isError) && (
        <p role="alert">
          {error ||
            l(
              'The order queue could not refresh.',
              'تعذّر تحديث قائمة الطلبات.',
            )}{' '}
          <UIButton tone="secondary" onClick={() => void orders.refetch()}>
            {l('Refresh', 'تحديث')}
          </UIButton>
        </p>
      )}
      {orders.isPending ? (
        <p role="status">{l('Loading orders…', 'جارٍ تحميل الطلبات…')}</p>
      ) : (
        !displayed.length && (
          <p>{l('No matching orders.', 'لا توجد طلبات مطابقة.')}</p>
        )
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {displayed.map((order) => {
          const clock = new Intl.DateTimeFormat(language, {
            timeZone: order.timezone,
            numberingSystem: 'latn',
            timeStyle: 'short',
          });
          const preparation = order.preparation_status as PreparationStatus;
          const fulfilled = preparation === 'collected';
          const minutes = Math.max(
            0,
            Math.floor(
              ((fulfilled ? Date.parse(order.preparation_collected_at) : now) -
                Date.parse(order.created_at)) /
                60000,
            ),
          );
          return (
            <SectionCard
              key={order.id}
              title={<span className="text-xl">#{order.number}</span>}
              subtitle={`${clock.format(new Date(order.created_at))} · ${formatQuantity(minutes, language)} ${l('min', 'دقيقة')}`}
              actions={
                <StatusBadge tone={preparationTone[preparation]} dot>
                  {preparationLabel(preparation, isArabic)}
                </StatusBadge>
              }
            >
              <div className="grid gap-2 text-sm">
                <p>
                  {typeLabels[order.fulfillment as (typeof types)[number]]} ·{' '}
                  {order.branches?.name}
                </p>
                <ul>
                  {order.order_items.map(
                    (item: {
                      id: string;
                      quantity: number;
                      product_name: string;
                      variant_name?: string;
                    }) => (
                      <li key={item.id}>
                        {formatQuantity(item.quantity, language)} ×{' '}
                        {tr(item.product_name)}{' '}
                        {item.variant_name && tr(item.variant_name)}
                      </li>
                    ),
                  )}
                </ul>
                {order.notes && <p className="break-words">{order.notes}</p>}
                <p className="font-semibold">
                  {money(order.total_minor, order.currency)} ·{' '}
                  {paymentStatus(order) === 'collected'
                    ? l('Paid', 'مدفوع')
                    : tr(paymentStatus(order) ?? '')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {!fulfilled && (
                    <UIButton
                      loading={busy.includes(order.id)}
                      disabled={busy.includes(order.id)}
                      onClick={() =>
                        void advance(
                          order.id,
                          preparation === 'preparing' ? 'ready' : 'collected',
                        )
                      }
                    >
                      {preparation === 'preparing'
                        ? l('Mark as Ready', 'الطلب جاهز — تنبيه العميل')
                        : l('Mark as Collected', 'تم تسليم الطلب')}
                    </UIButton>
                  )}
                  <UIButton tone="secondary" onClick={() => setSelected(order)}>
                    {l('Details', 'التفاصيل')}
                  </UIButton>
                </div>
              </div>
            </SectionCard>
          );
        })}
      </div>
    </section>
  );
}
