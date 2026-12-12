import { useMemo, useState } from 'react';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import type { DashboardController } from '@/features/dashboard/hooks/use-dashboard';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { FilterBar, FilterPills } from '@/components/ui/filter-bar';
import { SearchInput } from '@/components/ui/search-input';
import { UIButton } from '@/components/ui/button';
import { DataTable, TablePagination } from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/status-badge';
import { AppIcon } from '@/components/ui/icon';
import { Dialog } from '@/components/ui/modal';
import { useMoney } from '@/i18n/use-money';
import { api } from '@/services/api';
import { paymentStatus } from '@/features/orders/order-display';

export function PaymentsView({
  permittedOrders,
  orders,
  busy,
  run,
  transition,
  setSelected,
  setReceipt,
  setError,
}: Pick<
  DashboardController,
  | 'permittedOrders'
  | 'orders'
  | 'busy'
  | 'run'
  | 'transition'
  | 'setSelected'
  | 'setReceipt'
  | 'setError'
>) {
  const { isArabic, language } = useI18n();
  const tr = useCopy();
  const money = useMoney();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  const [search, setSearch] = useState('');
  const [logFilter, setLogFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewOrder, setPreviewOrder] = useState<any>(null);
  const pageSize = 10;

  const instaPayOrders = useMemo(
    () =>
      permittedOrders.filter(
        (o) =>
          o.payment_method === 'instapay' && o.status !== 'awaiting_receipt',
      ),
    [permittedOrders],
  );

  const pendingOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return instaPayOrders.filter((o) => {
      if (o.status !== 'awaiting_payment_verification') return false;
      if (!q) return true;
      return `${o.number} ${o.customer_name || ''} ${o.phone || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [instaPayOrders, search]);

  const approvedOrders = useMemo(
    () =>
      instaPayOrders.filter(
        (o) =>
          o.status !== 'awaiting_payment_verification' &&
          o.status !== 'payment_rejected' &&
          paymentStatus(o) === 'verified',
      ),
    [instaPayOrders],
  );

  const rejectedOrders = useMemo(
    () => instaPayOrders.filter((o) => o.status === 'payment_rejected'),
    [instaPayOrders],
  );

  const approvedTodayCount = useMemo(() => {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
    const today = fmt.format(new Date());
    return approvedOrders.filter(
      (o) => fmt.format(new Date(o.created_at)) === today,
    ).length;
  }, [approvedOrders]);

  const logRows = useMemo(() => {
    const allReviewed = [...approvedOrders, ...rejectedOrders].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    if (logFilter === 'approved') return approvedOrders;
    if (logFilter === 'rejected') return rejectedOrders;
    return allReviewed;
  }, [approvedOrders, rejectedOrders, logFilter]);

  const pagedPending = pendingOrders.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );

  function openReceiptPreview(order: any) {
    void run(async () => {
      const r = await api('receipt', { id: order.id });
      if (r.deleted) {
        setError(
          'Receipt expired or is not uploaded. Order and payment history remain saved.',
        );
      } else {
        setPreviewOrder(order);
        setPreviewUrl(r.url);
      }
    });
  }

  const formatDateTime = (iso: string) =>
    new Intl.DateTimeFormat(language, {
      numberingSystem: 'latn',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));

  return (
    <div className="grid gap-5">
      <PageHeader
        icon="payments"
        title={label('المدفوعات', 'Payments')}
        subtitle={label(
          'التحقق اليدوي من تحويلات الدفع عبر إنستاباي',
          'Manual verification of InstaPay payment transfers',
        )}
      />

      {/* 3 KPI Stat Cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          tone="warning"
          icon="clock"
          label={label('بانتظار التحقق', 'Awaiting Verification')}
          value={pendingOrders.length}
          subtitle={label('تحتاج مراجعة التحويل', 'Needs transfer review')}
        />
        <StatCard
          tone="success"
          icon="checkCircle"
          label={label('تم اعتمادها اليوم', 'Approved Today')}
          value={approvedTodayCount}
          subtitle={label('تحويلات مؤكدة اليوم', 'Verified transfers today')}
        />
        <StatCard
          tone="danger"
          icon="xCircle"
          label={label('مرفوضة', 'Rejected')}
          value={rejectedOrders.length}
          subtitle={label('منذ البداية', 'Total rejected')}
        />
      </section>

      {/* Pending Payments */}
      <SectionCard
        title={`${label('المدفوعات المعلقة', 'Pending Payments')} (${pendingOrders.length})`}
        icon="clock"
        iconTone="warning"
        bodyClassName="grid gap-4"
      >
        <FilterBar className="!mb-0 !border-0 !p-0 !shadow-none">
          <SearchInput
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearch('');
              setPage(1);
            }}
            placeholder={label(
              'بحث برقم الطلب أو اسم العميل أو الهاتف…',
              'Search by order #, customer name or phone…',
            )}
          />
          <UIButton
            tone="secondary"
            leadingIcon="refresh"
            loading={orders.isFetching}
            onClick={() => orders.refetch()}
          >
            {label('تحديث', 'Refresh')}
          </UIButton>
        </FilterBar>

        <DataTable
          rows={pagedPending}
          empty={label(
            'لا توجد مدفوعات معلقة للتحقق حاليًا.',
            'No pending payments awaiting verification.',
          )}
          footer={
            pendingOrders.length > pageSize ? (
              <TablePagination
                page={page}
                total={pendingOrders.length}
                pageSize={pageSize}
                onPage={setPage}
              />
            ) : undefined
          }
          mobileCard={(o: any) => (
            <div className="grid gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <strong className="text-sm font-extrabold text-[#741F28]">
                    #{o.number}
                  </strong>
                  <p className="!mt-0.5 text-xs text-[#7A6E68]">
                    {formatDateTime(o.created_at)}
                  </p>
                </div>
                <StatusBadge tone="warning" icon="clock">
                  {label('بانتظار التحقق', 'Awaiting verification')}
                </StatusBadge>
              </div>
              <div className="flex items-center justify-between text-sm">
                <div>
                  <strong className="block">{o.customer_name}</strong>
                  <span className="text-xs text-[#7A6E68]">{o.phone}</span>
                </div>
                <strong className="text-base text-[#211613]">
                  {tr(money(o.total_minor, o.currency))}
                </strong>
              </div>
              <div className="flex flex-wrap gap-2">
                <UIButton
                  size="sm"
                  tone="secondary"
                  leadingIcon="eye"
                  disabled={busy}
                  onClick={() => openReceiptPreview(o)}
                >
                  {label('الإيصال', 'Receipt')}
                </UIButton>
                <UIButton
                  size="sm"
                  tone="secondary"
                  leadingIcon="x"
                  disabled={busy}
                  onClick={() => transition(o, 'payment_rejected')}
                  className="flex-1"
                >
                  {label('رفض', 'Reject')}
                </UIButton>
                <UIButton
                  size="sm"
                  tone="primary"
                  leadingIcon="check"
                  disabled={busy}
                  onClick={() => transition(o, 'new')}
                  className="flex-1"
                >
                  {label('اعتماد', 'Approve')}
                </UIButton>
              </div>
            </div>
          )}
          columns={[
            {
              key: 'order',
              header: label('الطلب', 'Order'),
              cell: (o: any) => (
                <div>
                  <strong className="block text-[#741F28]">#{o.number}</strong>
                  <span className="text-xs text-[#8A7D77]">
                    {formatDateTime(o.created_at)}
                  </span>
                </div>
              ),
            },
            {
              key: 'customer',
              header: label('العميل', 'Customer'),
              cell: (o: any) => (
                <div className="flex items-center gap-2">
                  <AppIcon name="user" size={15} className="text-[#8A7D77]" />
                  <div>
                    <strong className="block text-sm">{o.customer_name}</strong>
                    <span className="text-xs text-[#8A7D77]">
                      <bdi>{o.phone}</bdi>
                    </span>
                  </div>
                </div>
              ),
            },
            {
              key: 'amount',
              header: label('المبلغ', 'Amount'),
              cell: (o: any) => (
                <strong className="text-[#211613]">
                  {tr(money(o.total_minor, o.currency))}
                </strong>
              ),
            },
            {
              key: 'method',
              header: label('طريقة الدفع', 'Method'),
              cell: () => (
                <StatusBadge tone="info" icon="creditCard">
                  {label('إنستاباي', 'InstaPay')}
                </StatusBadge>
              ),
            },
            {
              key: 'receipt',
              header: label('الإيصال', 'Receipt'),
              cell: (o: any) => (
                <UIButton
                  size="xs"
                  tone="secondary"
                  leadingIcon="eye"
                  disabled={busy}
                  onClick={() => openReceiptPreview(o)}
                >
                  {label('عرض الإيصال', 'View receipt')}
                </UIButton>
              ),
            },
            {
              key: 'status',
              header: label('الحالة', 'Status'),
              cell: () => (
                <StatusBadge tone="warning" icon="clock">
                  {label('بانتظار التحقق', 'Pending')}
                </StatusBadge>
              ),
            },
            {
              key: 'actions',
              header: label('الإجراءات', 'Actions'),
              align: 'end',
              cell: (o: any) => (
                <div className="inline-flex items-center justify-end gap-2">
                  <UIButton
                    size="xs"
                    tone="secondary"
                    leadingIcon="x"
                    disabled={busy}
                    onClick={() => transition(o, 'payment_rejected')}
                  >
                    {label('رفض', 'Reject')}
                  </UIButton>
                  <UIButton
                    size="xs"
                    tone="primary"
                    leadingIcon="check"
                    disabled={busy}
                    onClick={() => transition(o, 'new')}
                  >
                    {label('اعتماد', 'Approve')}
                  </UIButton>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      {/* Payments Log */}
      <SectionCard
        title={label('سجل المدفوعات', 'Payments Log')}
        icon="fileText"
        actions={
          <FilterPills
            value={logFilter}
            onChange={setLogFilter}
            options={[
              {
                id: 'all',
                label: label('الكل', 'All'),
                count: approvedOrders.length + rejectedOrders.length,
              },
              {
                id: 'approved',
                label: label('تم الاعتماد', 'Approved'),
                count: approvedOrders.length,
                icon: 'check',
              },
              {
                id: 'rejected',
                label: label('مرفوضة', 'Rejected'),
                count: rejectedOrders.length,
                icon: 'xCircle',
              },
            ]}
          />
        }
        bodyClassName="!p-0"
      >
        <DataTable
          className="!rounded-none !border-0 !shadow-none"
          rows={logRows.slice(0, 20)}
          empty={label(
            'لا توجد عمليات مراجعة بعد.',
            'No reviewed payments yet.',
          )}
          columns={[
            {
              key: 'order',
              header: label('الطلب', 'Order'),
              cell: (o: any) => (
                <div>
                  <strong className="block text-[#741F28]">#{o.number}</strong>
                  <span className="text-xs text-[#8A7D77]">
                    {formatDateTime(o.created_at)}
                  </span>
                </div>
              ),
            },
            {
              key: 'customer',
              header: label('العميل', 'Customer'),
              cell: (o: any) => (
                <div>
                  <strong className="block">{o.customer_name}</strong>
                  <span className="text-xs text-[#8A7D77]">
                    <bdi>{o.phone}</bdi>
                  </span>
                </div>
              ),
            },
            {
              key: 'amount',
              header: label('المبلغ', 'Amount'),
              cell: (o: any) => (
                <strong>{tr(money(o.total_minor, o.currency))}</strong>
              ),
            },
            {
              key: 'method',
              header: label('طريقة الدفع', 'Method'),
              cell: () => (
                <StatusBadge tone="info">
                  {label('إنستاباي', 'InstaPay')}
                </StatusBadge>
              ),
            },
            {
              key: 'status',
              header: label('الحالة', 'Status'),
              cell: (o: any) =>
                o.status === 'payment_rejected' ? (
                  <StatusBadge tone="danger" icon="xCircle">
                    {label('مرفوضة', 'Rejected')}
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="success" icon="checkCircle">
                    {label('تم الاعتماد', 'Approved')}
                  </StatusBadge>
                ),
            },
            {
              key: 'view',
              header: label('عرض', 'View'),
              align: 'end',
              cell: (o: any) => (
                <UIButton
                  size="xs"
                  tone="secondary"
                  leadingIcon="eye"
                  onClick={() => {
                    setSelected(o);
                    setReceipt('');
                  }}
                >
                  {label('عرض', 'View')}
                </UIButton>
              ),
            },
          ]}
        />
      </SectionCard>

      {/* Receipt Preview Dialog */}
      <Dialog
        open={!!previewUrl}
        title={
          previewOrder
            ? `${label('إيصال الدفع للطلب', 'Payment receipt for order')} #${previewOrder.number}`
            : label('إيصال الدفع', 'Payment receipt')
        }
        onClose={() => {
          setPreviewUrl('');
          setPreviewOrder(null);
        }}
        footer={
          previewOrder && (
            <>
              <UIButton
                tone="secondary"
                leadingIcon="x"
                disabled={busy}
                onClick={async () => {
                  const target = previewOrder;
                  setPreviewUrl('');
                  setPreviewOrder(null);
                  await transition(target, 'payment_rejected');
                }}
              >
                {label('رفض الدفع', 'Reject')}
              </UIButton>
              <UIButton
                tone="primary"
                leadingIcon="check"
                disabled={busy}
                onClick={async () => {
                  const target = previewOrder;
                  setPreviewUrl('');
                  setPreviewOrder(null);
                  await transition(target, 'new');
                }}
              >
                {label('اعتماد التحويل', 'Approve Transfer')}
              </UIButton>
            </>
          )
        }
      >
        {previewUrl && (
          <div className="grid gap-3">
            {previewOrder && (
              <p className="!m-0 rounded-xl bg-[#FAF7F4] p-3 text-xs text-[#4A3B36]">
                {label(
                  `تحققي من وصول مبلغ ${tr(money(previewOrder.total_minor, previewOrder.currency))} فعليًا في حسابك قبل الاعتماد.`,
                  `Verify ${tr(money(previewOrder.total_minor, previewOrder.currency))} actually arrived before approving. A screenshot is evidence only.`,
                )}
              </p>
            )}
            <img
              src={previewUrl}
              alt={label('إيصال تحويل إنستاباي', 'InstaPay transfer receipt')}
              className="max-h-[60vh] w-full rounded-2xl border border-solid border-[#E7DFD8] object-contain bg-[#FAF7F4]"
            />
          </div>
        )}
      </Dialog>
    </div>
  );
}
