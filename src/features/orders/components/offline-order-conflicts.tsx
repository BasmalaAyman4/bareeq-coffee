import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UIButton } from '@/components/ui/button';
import { DataTable } from '@/components/ui/table';
import { Dialog } from '@/components/ui/modal';
import { StatusBadge } from '@/components/ui/status-badge';
import { useI18n } from '@/i18n/i18n-provider';
import { useMoney } from '@/i18n/use-money';
import { supabase } from '@/lib/supabase';

type Conflict = {
  transactionId: string;
  leaseId: string;
  branch: string;
  occurredAt: string;
  collectedMinor: number;
  paymentMethod: 'cash' | 'card';
  issue: string;
  items: { id: string; name: string | null; quantity: number }[];
  ingredients: {
    id: string;
    name: string;
    nameAr: string;
    unit: string;
    required: number;
    available: number;
    shortage: number;
  }[];
};

export function OfflineOrderConflicts() {
  const { isArabic, language } = useI18n();
  const money = useMoney();
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  const [selected, setSelected] = useState<Conflict>();
  const [resolved, setResolved] = useState(false);
  const client = useQueryClient();
  const queryKey = ['founder-offline-order-conflicts'];
  const conflicts = useQuery({
    queryKey,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bareeq_offline_conflicts');
      if (error) throw error;
      return data as Conflict[];
    },
  });
  const resolve = useMutation({
    mutationFn: async (row: Conflict) => {
      const { error } = await supabase.rpc('bareeq_resolve_offline_conflict', {
        p_lease: row.leaseId,
        p_transaction: row.transactionId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setSelected(undefined);
      setResolved(true);
      void client.invalidateQueries();
    },
    onError: () => void client.invalidateQueries({ queryKey }),
  });
  const rows = conflicts.data ?? [];
  const detail =
    rows.find((row) => row.transactionId === selected?.transactionId) ??
    selected;
  const reference = (row: Conflict) => 'OFF-' + row.transactionId.toUpperCase();
  const stamp = new Intl.DateTimeFormat(language, {
    numberingSystem: 'latn',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const count = new Intl.NumberFormat(language, { numberingSystem: 'latn' });
  return (
    <>
      <p className="text-sm">
        {label(
          'النقد المحصل بانتظار التسوية',
          'Collected payments awaiting reconciliation',
        )}{' '}
        <strong>
          {money(
            rows.reduce((sum, row) => sum + Number(row.collectedMinor), 0),
          )}
        </strong>
      </p>
      {resolved && (
        <p role="status">{label('تمت تسوية الطلب.', 'Order reconciled.')}</p>
      )}
      <DataTable
        rows={rows}
        getRowKey={(row) => row.transactionId}
        empty={
          conflicts.isPending
            ? label('جاري التحميل…', 'Loading…')
            : conflicts.isError
              ? label(
                  'تعذر تحميل تعارضات المزامنة.',
                  'Could not load synchronization conflicts.',
                )
              : label(
                  'لا توجد تعارضات مزامنة.',
                  'No synchronization conflicts.',
                )
        }
        columns={[
          {
            key: 'receipt',
            header: label('الإيصال', 'Receipt'),
            cell: reference,
          },
          {
            key: 'branch',
            header: label('الفرع', 'Branch'),
            cell: (row) => row.branch,
          },
          {
            key: 'payment',
            header: label('طريقة الدفع', 'Payment method'),
            cell: (row) =>
              row.paymentMethod === 'card'
                ? label('فيزا', 'Visa')
                : label('نقدًا', 'Cash'),
          },
          {
            key: 'time',
            header: label('وقت البيع', 'Sale time'),
            cell: (row) => stamp.format(new Date(row.occurredAt)),
          },
          {
            key: 'cash',
            header: label('النقد المحصل', 'Cash collected'),
            cell: (row) => money(row.collectedMinor),
          },
          {
            key: 'state',
            header: label('الحالة', 'Status'),
            cell: () => (
              <StatusBadge tone="warning">
                {label('تحتاج مراجعة', 'Requires attention')}
              </StatusBadge>
            ),
          },
          {
            key: 'action',
            header: label('الإجراءات', 'Actions'),
            cell: (row) => (
              <UIButton
                size="sm"
                tone="outline"
                onClick={() => {
                  resolve.reset();
                  setResolved(false);
                  setSelected(row);
                }}
              >
                {label('عرض التفاصيل', 'View details')}
              </UIButton>
            ),
          },
        ]}
      />
      {detail && (
        <Dialog
          open
          title={reference(detail)}
          direction={isArabic ? 'rtl' : 'ltr'}
          onClose={() => setSelected(undefined)}
          dismissible={!resolve.isPending}
          footer={
            detail.issue === 'INSUFFICIENT_STOCK' && (
              <UIButton
                disabled={resolve.isPending}
                onClick={() => resolve.mutate(detail)}
              >
                {label('إعادة محاولة التسوية', 'Retry reconciliation')}
              </UIButton>
            )
          }
        >
          <div className="grid gap-3 text-sm">
            <p>
              {detail.branch} · {stamp.format(new Date(detail.occurredAt))} ·{' '}
              {money(detail.collectedMinor)}
            </p>
            <ul>
              {detail.items.map((item, index) => (
                <li key={index}>
                  {item.name ?? item.id} × {count.format(item.quantity)}
                </li>
              ))}
            </ul>
            <p>
              {detail.issue === 'INSUFFICIENT_STOCK'
                ? label(
                    'سجّل المخزون المتاح فعليًا، ثم أعد محاولة التسوية.',
                    'Record the actual stock through the inventory workflows, then retry reconciliation.',
                  )
                : label(
                    'تحتاج هذه العملية إلى مراجعة مختصة.',
                    'This transaction requires further review.',
                  )}
            </p>
            <DataTable
              rows={detail.ingredients}
              getRowKey={(row) => row.id}
              columns={[
                {
                  key: 'ingredient',
                  header: label('المكوّن', 'Ingredient'),
                  cell: (row) => (
                    <>
                      {(isArabic && row.nameAr) || row.name || row.id}{' '}
                      {row.unit && <small>({row.unit})</small>}
                    </>
                  ),
                },
                {
                  key: 'required',
                  header: label('المطلوب', 'Required'),
                  cell: (row) => row.required,
                },
                {
                  key: 'available',
                  header: label('المتاح', 'Available'),
                  cell: (row) => row.available,
                },
                {
                  key: 'shortage',
                  header: label('العجز', 'Shortage'),
                  cell: (row) => row.shortage,
                },
              ]}
            />
            {resolve.isError && (
              <p role="alert">
                {label('تعذرت التسوية', 'Reconciliation failed')} ·{' '}
                {resolve.error.message}
              </p>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
