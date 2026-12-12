import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { formatQuantity } from '@/lib/number-format';
import { Dialog } from '@/components/ui/modal';
import { UIButton } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { NoticeBanner } from '@/components/ui/feedback';
import { useMoney } from '@/i18n/use-money';
import {
  paymentStatus,
  isPaymentCollected,
  statusLabel,
  statusTone,
} from '@/features/orders/order-display';
import type { DashboardController } from '@/features/dashboard/hooks/use-dashboard';
import { OrderAmounts } from './order-amounts';
import { useState } from 'react';
import { CounterReceipt } from '@/features/counter/components/counter-receipt';
import {
  preparationLabel,
  preparationTone,
  type PreparationStatus,
} from '../preparation';
import { api } from '@/services/api';
import { useQuery } from '@tanstack/react-query';

export function OrderDetailsModal({
  selected,
  setSelected,
  setReceipt,
  busy,
  transition,
  collectPayment,
}: Pick<
  DashboardController,
  | 'founder'
  | 'setError'
  | 'busy'
  | 'selected'
  | 'setSelected'
  | 'receipt'
  | 'setReceipt'
  | 'run'
  | 'transition'
  | 'collectPayment'
>) {
  const tr = useCopy();
  const money = useMoney(selected?.currency);
  const { t, isArabic, language } = useI18n();
  const [printOrderId, setPrintOrderId] = useState<string | null>(null);
  const preparation = selected?.preparation_status as
    PreparationStatus | undefined;
  const staff = useQuery({
    queryKey: [
      'preparation-detail',
      selected?.id,
      selected?.preparation_ready_by,
      selected?.preparation_collected_by,
    ],
    queryFn: () =>
      api<{ readyBy?: string; collectedBy?: string; timezone?: string }>(
        'buzzer_details',
        { order_id: selected.id },
      ),
    enabled: !!preparation,
    retry: false,
  });
  const label = (en: string, ar: string) => (isArabic ? ar : en);
  const timestamp = (value: string | null) =>
    value
      ? new Intl.DateTimeFormat(language, {
          dateStyle: 'short',
          timeStyle: 'short',
          numberingSystem: 'latn',
          timeZone: staff.data?.timezone ?? selected?.timezone,
        }).format(new Date(value))
      : '—';

  if (printOrderId && selected?.id === printOrderId) {
    return (
      <CounterReceipt
        orderId={printOrderId}
        onClose={() => setPrintOrderId(null)}
      />
    );
  }

  return (
    <Dialog
      open={!!selected}
      title={selected ? `${t('orders')} #${selected.number}` : t('orders')}
      onClose={() => {
        setSelected(null);
        setReceipt('');
        history.replaceState({}, '', location.pathname);
      }}
    >
      {selected && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-4">
            <div>
              <strong className="block text-base font-extrabold text-[#211613]">
                {selected.customer_name || t('counterSale')}
              </strong>
              <p className="!mt-1 text-xs text-[#7A6E68]">
                <bdi>{selected.phone}</bdi> · {tr(selected.source)} ·{' '}
                {tr(selected.fulfillment.replace('_', ' '))}
              </p>
              {selected.notes && (
                <p className="!mt-1.5 text-xs text-[#4A3B36]">
                  {selected.notes}
                </p>
              )}
            </div>
            <StatusBadge tone={statusTone(selected.status, selected)} dot>
              {tr(statusLabel(selected.status, selected))}
            </StatusBadge>
          </div>

          {preparation && (
            <dl className="grid grid-cols-2 gap-3 rounded-xl border p-4 text-sm sm:grid-cols-3">
              <div>
                <dt>{label('Preparation status', 'حالة التحضير')}</dt>
                <dd>
                  <StatusBadge tone={preparationTone[preparation]}>
                    {preparationLabel(preparation, isArabic)}
                  </StatusBadge>
                </dd>
              </div>
              <div>
                <dt>{label('Created at', 'وقت إنشاء الطلب')}</dt>
                <dd>{timestamp(selected.created_at)}</dd>
              </div>
              <div>
                <dt>{label('Ready at', 'وقت الجاهزية')}</dt>
                <dd>
                  {timestamp(selected.preparation_ready_at)}{' '}
                  {staff.data?.readyBy && <span>· {staff.data.readyBy}</span>}
                </dd>
              </div>
              <div>
                <dt>{label('Collected at', 'وقت التسليم')}</dt>
                <dd>
                  {timestamp(selected.preparation_collected_at)}{' '}
                  {staff.data?.collectedBy && (
                    <span>· {staff.data.collectedBy}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>{label('Preparation duration', 'مدة التحضير')}</dt>
                <dd>
                  {selected.preparation_ready_at
                    ? `${formatQuantity(Math.max(0, (Date.parse(selected.preparation_ready_at) - Date.parse(selected.created_at)) / 60000), language)} ${label('min', 'دقيقة')}`
                    : '—'}
                </dd>
              </div>
            </dl>
          )}
          {selected.source === 'cashier' && (
            <div>
              <UIButton
                tone="outline"
                size="sm"
                leadingIcon="printer"
                onClick={() => setPrintOrderId(selected.id)}
              >
                {isArabic ? 'طباعة الريسيت' : 'Print receipt'}
              </UIButton>
            </div>
          )}

          {selected.fulfillment === 'delivery' && (
            <div className="rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5 text-xs">
              <strong className="block text-[#4B1519]">
                {isArabic ? 'عنوان التوصيل' : 'Delivery address'}
              </strong>
              <p className="!mt-1 whitespace-pre-wrap text-[#3D2E29]">
                {selected.delivery_address}
              </p>
            </div>
          )}

          <div className="divide-y divide-[#EFE9E3] rounded-2xl border border-solid border-[#EFE9E3] bg-white px-4">
            {selected.order_items.map((i: any) => (
              <div
                className="flex items-start justify-between gap-3 py-3 text-sm"
                key={i.id}
              >
                <span>
                  <strong className="text-[#211613]">
                    {formatQuantity(i.quantity, language)} ×{' '}
                    {tr(i.product_name)} {tr(i.variant_name ?? '')}
                  </strong>
                  {i.order_item_modifiers?.length > 0 && (
                    <small className="mt-0.5 block text-xs text-[#7A6E68]">
                      {i.order_item_modifiers
                        .map((m: any) => tr(m.name))
                        .join(', ')}
                    </small>
                  )}
                </span>
                <strong className="shrink-0 text-[#4B1519]">
                  {tr(money(i.line_minor))}
                </strong>
              </div>
            ))}
          </div>

          <OrderAmounts
            itemsMinor={selected.total_minor - (selected.delivery_minor ?? 0)}
            deliveryMinor={selected.delivery_minor ?? 0}
            totalMinor={selected.total_minor}
            currency={selected.currency}
          />

          <div className="flex items-center justify-between gap-2 border-t pt-3">
            <span>
              {isArabic ? 'حالة التحصيل' : 'Payment collection'} —{' '}
              {selected.payment_method}
            </span>
            <StatusBadge
              tone={isPaymentCollected(selected) ? 'success' : 'neutral'}
            >
              {isPaymentCollected(selected)
                ? isArabic
                  ? 'محصل'
                  : 'Collected'
                : isArabic
                  ? 'غير محصل'
                  : 'Uncollected'}
            </StatusBadge>
          </div>
          {['awaiting_receipt', 'awaiting_payment_verification'].includes(
            selected.status,
          ) && (
            <NoticeBanner tone="warning" icon="alertTriangle">
              {isArabic
                ? 'طلب تاريخي من نظام الدفع السابق. لم يتم اعتباره مدفوعًا.'
                : 'Historical order from the discontinued payment flow. It has not been marked as paid.'}
            </NoticeBanner>
          )}
          {selected.source === 'web' && (
            <div className="flex flex-wrap gap-2">
              {selected.payment_collection_mode === 'on_delivery' &&
                ['ready', 'completed'].includes(selected.status) &&
                (paymentStatus(selected) === 'unpaid' ||
                  (selected.payment_method === 'instapay' &&
                    !paymentStatus(selected))) && (
                  <UIButton
                    disabled={busy}
                    onClick={() => collectPayment(selected)}
                  >
                    {isArabic
                      ? 'تسجيل تحصيل المبلغ'
                      : 'Record payment collection'}
                  </UIButton>
                )}
              {selected.status === 'new' && (
                <UIButton
                  disabled={busy}
                  onClick={() => transition(selected, 'accepted')}
                >
                  {isArabic ? 'قبول الطلب' : 'Accept order'}
                </UIButton>
              )}
              {selected.status === 'accepted' && (
                <UIButton
                  disabled={busy}
                  onClick={() => transition(selected, 'preparing')}
                >
                  {isArabic ? 'بدء التحضير' : 'Start preparation'}
                </UIButton>
              )}
              {selected.status === 'preparing' && (
                <UIButton
                  disabled={busy}
                  onClick={() => transition(selected, 'ready')}
                >
                  {isArabic ? 'جاهز للتسليم' : 'Mark ready'}
                </UIButton>
              )}
              {selected.status === 'ready' && (
                <UIButton
                  disabled={busy || !isPaymentCollected(selected)}
                  onClick={() => transition(selected, 'completed')}
                >
                  {isArabic ? 'إكمال الطلب' : 'Complete order'}
                </UIButton>
              )}
              {['new', 'accepted', 'preparing', 'ready'].includes(
                selected.status,
              ) && (
                <UIButton
                  tone="secondary"
                  disabled={busy}
                  onClick={() => transition(selected, 'cancelled')}
                >
                  {isArabic ? 'إلغاء الطلب' : 'Cancel order'}
                </UIButton>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
