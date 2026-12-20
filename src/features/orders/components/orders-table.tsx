import { OfflineOrderConflicts } from './offline-order-conflicts';
import { useMemo, useState } from 'react';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { DataTable, TablePagination } from '@/components/ui/table';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { FilterBar, FilterPills } from '@/components/ui/filter-bar';
import { ErrorBanner } from '@/components/ui/feedback';
import { AppIcon } from '@/components/ui/icon';
import {
  orderTypeLabel,
  paymentStatus,
  statusLabel,
  statusTone,
} from '@/features/orders/order-display';
import { useMoney } from '@/i18n/use-money';
import type { DashboardController } from '@/features/dashboard/hooks/use-dashboard';
import {
  preparationLabel,
  preparationStatuses,
  preparationTone,
  type PreparationStatus,
} from '../preparation';

function PreparationBadge({
  status,
  arabic,
}: {
  status: PreparationStatus;
  arabic: boolean;
}) {
  return (
    <StatusBadge tone={preparationTone[status]} dot>
      {preparationLabel(status, arabic)}
    </StatusBadge>
  );
}

export function OrdersTable({
  founder,
  search,
  setSearch,
  filter,
  setFilter,
  setSelected,
  setReceipt,
  orders,
  permittedOrders,
  visible,
}: Pick<
  DashboardController,
  | 'founder'
  | 'search'
  | 'setSearch'
  | 'filter'
  | 'setFilter'
  | 'setSelected'
  | 'setReceipt'
  | 'orders'
  | 'permittedOrders'
  | 'visible'
>) {
  const tr = useCopy();
  const money = useMoney();
  const { t, isArabic, language } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  const statusTab = filter;
  const [showConflicts, setShowConflicts] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [branchId, setBranchId] = useState('all');
  const [preparation, setPreparation] = useState('');
  const branches = useMemo(
    () =>
      Array.from(
        new Map(
          permittedOrders.map((o) => [
            o.branch_id,
            o.branches?.name ?? o.branch_id,
          ]),
        ).entries(),
      ),
    [permittedOrders],
  );
  const branchOrders = useMemo(
    () =>
      permittedOrders.filter(
        (o) => branchId === 'all' || o.branch_id === branchId,
      ),
    [permittedOrders, branchId],
  );

  const counts = useMemo(() => {
    const all = branchOrders.length;
    const preparing = branchOrders.filter((o) =>
      ['new', 'accepted', 'preparing'].includes(o.status),
    ).length;
    const ready = branchOrders.filter((o) => o.status === 'ready').length;
    const completed = branchOrders.filter(
      (o) => o.status === 'completed',
    ).length;
    const cancelled = branchOrders.filter((o) =>
      ['cancelled', 'payment_rejected'].includes(o.status),
    ).length;
    return { all, preparing, ready, completed, cancelled };
  }, [branchOrders]);

  const displayed = useMemo(() => {
    const base = founder
      ? branchOrders
      : visible.filter((o) => branchId === 'all' || o.branch_id === branchId);
    const q = search.trim().toLowerCase();
    return base.filter((o) => {
      if (founder && preparation && o.preparation_status !== preparation)
        return false;
      if (founder) {
        if (
          filter === 'active' &&
          [
            'completed',
            'cancelled',
            'payment_rejected',
            'awaiting_receipt',
          ].includes(o.status)
        )
          return false;
      }
      if (
        statusTab === 'preparing' &&
        !['new', 'accepted', 'preparing'].includes(o.status)
      )
        return false;
      if (statusTab === 'ready' && o.status !== 'ready') return false;
      if (statusTab === 'completed' && o.status !== 'completed') return false;
      if (
        statusTab === 'cancelled' &&
        !['cancelled', 'payment_rejected'].includes(o.status)
      )
        return false;
      if (
        q &&
        !`${o.number} ${o.customer_name || ''} ${o.phone || ''}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [
    founder,
    branchOrders,
    branchId,
    visible,
    filter,
    statusTab,
    search,
    preparation,
  ]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(displayed.length / pageSize)),
  );
  const paged = displayed.slice((safePage - 1) * pageSize, safePage * pageSize);

  const formatTime = (iso: string) =>
    new Intl.DateTimeFormat(language, {
      numberingSystem: 'latn',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));

  const openDetails = (o: any) => {
    setSelected(o);
    setReceipt('');
  };

  return (
    <div className="grid gap-4">
      {founder && (
        <>
          <PageHeader
            icon="orders"
            title={label('الطلبات', 'Orders')}
            subtitle={label(
              'إدارة طلبات متجرك من المراجعة وحتى التسليم',
              'Manage store orders from verification through handover',
            )}
          />

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <StatCard
              tone="brand"
              icon="orders"
              label={label('إجمالي الطلبات', 'Total Orders')}
              value={counts.all}
              onClick={() => {
                setFilter('all');
                setPage(1);
              }}
            />
            <StatCard
              icon="coffee"
              label={label('قيد التحضير', 'Preparing')}
              value={counts.preparing}
              active={statusTab === 'preparing'}
              onClick={() => {
                setFilter('preparing');
                setPage(1);
              }}
            />
            <StatCard
              icon="packageCheck"
              label={label('جاهزة', 'Ready')}
              value={counts.ready}
              active={statusTab === 'ready'}
              onClick={() => {
                setFilter('ready');
                setPage(1);
              }}
            />
            <StatCard
              icon="checkCircle"
              label={label('مكتملة', 'Completed')}
              value={counts.completed}
              active={statusTab === 'completed'}
              onClick={() => {
                setFilter('completed');
                setPage(1);
              }}
            />
            <StatCard
              icon="xCircle"
              label={label('ملغاة', 'Cancelled')}
              value={counts.cancelled}
              active={statusTab === 'cancelled'}
              onClick={() => {
                setFilter('cancelled');
                setPage(1);
              }}
            />
          </section>
        </>
      )}

      {founder && (
        <div>
          <UIButton
            tone="outline"
            size="sm"
            aria-pressed={showConflicts}
            onClick={() => setShowConflicts(!showConflicts)}
          >
            {showConflicts
              ? label('كل الطلبات', 'All orders')
              : label('تعارضات المزامنة', 'Sync conflicts')}
          </UIButton>
        </div>
      )}
      {founder && showConflicts ? (
        <OfflineOrderConflicts />
      ) : (
        <>
          <FilterBar
            searchFilters={founder ? 3 : 2}
            pills={
              founder ? (
                <FilterPills
                  value={statusTab}
                  onChange={(next) => {
                    setFilter(next);
                    setPage(1);
                  }}
                  options={[
                    {
                      id: 'all',
                      label: label('الكل', 'All'),
                      count: counts.all,
                    },
                    {
                      id: 'preparing',
                      label: label('قيد التحضير', 'Preparing'),
                      count: counts.preparing,
                      icon: 'coffee',
                    },
                    {
                      id: 'ready',
                      label: label('جاهزة', 'Ready'),
                      count: counts.ready,
                      icon: 'package',
                    },
                    {
                      id: 'completed',
                      label: label('مكتملة', 'Completed'),
                      count: counts.completed,
                      icon: 'checkCircle',
                    },
                    {
                      id: 'cancelled',
                      label: label('ملغاة', 'Cancelled'),
                      count: counts.cancelled,
                      icon: 'xCircle',
                    },
                  ]}
                />
              ) : undefined
            }
            meta={
              <>
                <span className="inline-flex items-center gap-2 font-semibold text-[#2E1E1B]">
                  <span className="size-2 rounded-full bg-[#16A34A]" />
                  {displayed.length} {t('orders').toLowerCase()}
                </span>
                <span>
                  {t('liveAlerts')} · {t('refresh')}
                </span>
              </>
            }
          >
            <SearchInput
              placeholder={label(
                'بحث في الطلبات (رقم الطلب، اسم العميل، الهاتف)…',
                'Search orders (order #, customer, phone)…',
              )}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              onClear={() => {
                setSearch('');
                setPage(1);
              }}
            />
            <Select
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">{label('كل الفروع', 'All branches')}</option>
              {branches.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
            <Select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">{t('allOrders')}</option>
              <option value="active">{t('activeOrders')}</option>
              {founder && (
                <>
                  <option value="preparing">
                    {label('قيد التحضير', 'Preparing')}
                  </option>
                  <option value="ready">{label('جاهز', 'Ready')}</option>
                  <option value="completed">
                    {label('مكتمل', 'Completed')}
                  </option>
                  <option value="cancelled">
                    {label('ملغى', 'Cancelled')}
                  </option>
                </>
              )}
            </Select>
            {founder && (
              <Select
                value={preparation}
                aria-label={label('حالة التحضير', 'Preparation status')}
                onChange={(event) => {
                  setPreparation(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">
                  {label('كل حالات التحضير', 'All preparation statuses')}
                </option>
                {preparationStatuses.map((status) => (
                  <option key={status} value={status}>
                    {preparationLabel(status, isArabic)}
                  </option>
                ))}
              </Select>
            )}
            <UIButton
              tone="secondary"
              leadingIcon="refresh"
              disabled={orders.isFetching}
              loading={orders.isFetching}
              onClick={() => orders.refetch()}
            >
              {t('refresh')}
            </UIButton>
          </FilterBar>

          {orders.isError && (
            <ErrorBanner
              message={tr(
                'Unable to refresh the queue. Previously loaded orders may be out of date.',
              )}
              onRetry={() => orders.refetch()}
              retryLabel={t('refresh')}
            />
          )}

          <DataTable
            rows={paged}
            empty={orders.isPending ? t('loading') : t('noOrders')}
            footer={
              displayed.length > 0 ? (
                <TablePagination
                  page={safePage}
                  total={displayed.length}
                  pageSize={pageSize}
                  onPage={setPage}
                  onPageSize={(next) => {
                    setPageSize(next);
                    setPage(1);
                  }}
                  pageSizeOptions={[10, 20, 50]}
                />
              ) : undefined
            }
            mobileCard={(o: any) => (
              <div className="grid gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <strong className="text-sm font-extrabold text-[#741F28]">
                      #{o.number}
                    </strong>
                    <span className="ms-2 text-xs text-[#7A6E68]">
                      {formatTime(o.created_at)}
                    </span>
                  </div>
                  <StatusBadge tone={statusTone(o.status, o)} dot>
                    {tr(statusLabel(o.status, o))}
                  </StatusBadge>
                  {founder && o.preparation_status && (
                    <PreparationBadge
                      status={o.preparation_status}
                      arabic={isArabic}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <strong className="block truncate text-sm text-[#211613]">
                      {o.customer_name || t('counterSale')}
                    </strong>
                    <span className="text-xs text-[#7A6E68]">
                      {o.order_items.reduce(
                        (n: number, i: any) => n + i.quantity,
                        0,
                      )}{' '}
                      {t('items')} · {tr(orderTypeLabel(o))}
                    </span>
                  </div>
                  <strong className="shrink-0 text-sm text-[#211613]">
                    {tr(money(o.total_minor, o.currency))}
                  </strong>
                </div>
                <UIButton
                  size="sm"
                  tone="secondary"
                  leadingIcon="eye"
                  onClick={() => openDetails(o)}
                  className="w-full"
                >
                  {label('عرض التفاصيل', 'View Details')}
                </UIButton>
              </div>
            )}
            columns={[
              {
                key: 'order',
                header: label('رقم الطلب', 'Order #'),
                cell: (o: any) => (
                  <div className="min-w-24">
                    <strong className="block text-[#741F28]">
                      #{o.number}
                    </strong>
                    <span className="text-xs text-[#8A7D77]">
                      {formatTime(o.created_at)}
                    </span>
                  </div>
                ),
              },
              {
                key: 'customer',
                header: label('اسم العميل', 'Customer'),
                cell: (o: any) => (
                  <div className="flex items-center gap-2">
                    <AppIcon name="user" size={15} className="text-[#8A7D77]" />
                    <div>
                      <strong className="block">
                        {o.customer_name || t('counterSale')}
                      </strong>
                      <span className="text-xs text-[#8A7D77]">
                        <bdi>{o.phone || t('phone')}</bdi>
                      </span>
                    </div>
                  </div>
                ),
              },
              {
                key: 'channel',
                header: label('المصدر وطريقة الدفع', 'Channel & Payment'),
                cell: (o: any) => (
                  <div>
                    <strong className="block text-xs">
                      {tr(orderTypeLabel(o))}
                    </strong>
                    <span className="text-xs text-[#8A7D77]">
                      {o.payment_method === 'cash'
                        ? t('cash')
                        : o.payment_method === 'card'
                          ? t('visa')
                          : paymentStatus(o) === 'verified'
                            ? `${t('instapay')} ✓`
                            : `${t('instapay')} …`}
                    </span>
                  </div>
                ),
              },
              {
                key: 'items',
                header: label('عدد المنتجات', 'Items'),
                align: 'center',
                cell: (o: any) =>
                  o.order_items.reduce(
                    (n: number, i: any) => n + i.quantity,
                    0,
                  ),
              },
              {
                key: 'total',
                header: label('الإجمالي', 'Total'),
                align: 'end',
                cell: (o: any) => (
                  <strong>{tr(money(o.total_minor, o.currency))}</strong>
                ),
              },
              {
                key: 'status',
                header: label('الحالة', 'Status'),
                cell: (o: any) => (
                  <StatusBadge tone={statusTone(o.status, o)} dot>
                    {tr(statusLabel(o.status, o))}
                  </StatusBadge>
                ),
              },
              ...(founder
                ? [
                    {
                      key: 'preparation',
                      header: label('حالة التحضير', 'Preparation status'),
                      cell: (o: any) =>
                        o.preparation_status ? (
                          <PreparationBadge
                            status={o.preparation_status}
                            arabic={isArabic}
                          />
                        ) : (
                          '—'
                        ),
                    },
                  ]
                : []),
              {
                key: 'action',
                header: label('الإجراءات', 'Actions'),
                align: 'end',
                cell: (o: any) => (
                  <UIButton
                    tone="secondary"
                    size="xs"
                    leadingIcon="eye"
                    onClick={() => openDetails(o)}
                  >
                    {label('عرض التفاصيل', 'View details')}
                  </UIButton>
                ),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}
