import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { NoticeBanner } from '@/components/ui/feedback';
import { useI18n, useCopy } from '@/i18n/i18n-provider';
import type { DashboardController } from './hooks/use-dashboard';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { UIButton } from '@/components/ui/button';
import { AppImage } from '@/components/ui/app-image';
import { StatusBadge } from '@/components/ui/status-badge';
import { DataTable } from '@/components/ui/table';
import { AreaLineChart, DonutChart } from '@/components/ui/charts';
import { useMoney } from '@/i18n/use-money';
import { formatQuantity } from '@/lib/number-format';
import {
  useInventoryAccess,
  useInventoryRead,
} from '@/features/inventory/hooks';
import type { InventoryItem, Overview, Page } from '@/features/inventory/types';
import {
  statusLabel,
  statusTone,
  isOrderPaymentOutstanding,
} from '@/features/orders/order-display';

export function FounderOverview({
  controller,
}: {
  controller: DashboardController;
}) {
  const { isArabic, language } = useI18n();
  const tr = useCopy();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  const { permittedOrders, setView, setSelected, setReceipt, identity } =
    controller;

  const userId = identity.data?.user;
  const access = useInventoryAccess(userId);
  const dueCounts = useQuery({
    queryKey: [
      'inventory',
      userId,
      'scheduled-count-notifications',
      access.data,
    ],
    enabled: !!userId && !!access.data,
    refetchInterval: 60000,
    queryFn: async () => {
      const results = await Promise.all(
        (access.data ?? []).flatMap((org) =>
          org.branches.map(async (branch) => {
            const { data, error } = await supabase.rpc('management_read', {
              p_org: org.organization_id,
              p_branch: branch.id,
              p_view: 'counts',
            });
            if (error) return null;
            return {
              branch: branch.name,
              pending: Number(data?.summary?.scheduled_pending ?? 0),
            };
          }),
        ),
      );
      return results.filter((r) => r && r.pending > 0);
    },
  });
  const org = access.data?.[0];
  const money = useMoney(org?.currency);
  const branch = org?.branches[0];
  const invScope =
    org && branch && userId
      ? { organization: org, branchId: branch.id, userId }
      : null;

  const invOverview = useInventoryRead<Overview>(
    invScope ?? {
      userId: '',
      organization: {
        organization_id: '',
        name: '',
        currency: 'EGP',
        timezone: 'Africa/Cairo',
        procurement: false,
        branches: [],
      },
      branchId: '',
    },
    'overview',
    1,
    '',
    null,
    '',
    !!invScope,
  );

  const lowItems = useInventoryRead<Page<InventoryItem>>(
    invScope ?? {
      userId: '',
      organization: {
        organization_id: '',
        name: '',
        currency: 'EGP',
        timezone: 'Africa/Cairo',
        procurement: false,
        branches: [],
      },
      branchId: '',
    },
    'items',
    1,
    '',
    null,
    'low',
    !!invScope,
  );

  const outItems = useInventoryRead<Page<InventoryItem>>(
    invScope ?? {
      userId: '',
      organization: {
        organization_id: '',
        name: '',
        currency: 'EGP',
        timezone: 'Africa/Cairo',
        procurement: false,
        branches: [],
      },
      branchId: '',
    },
    'items',
    1,
    '',
    null,
    'out',
    !!invScope,
  );

  const stats = useMemo(() => {
    const excluded = new Set([
      'cancelled',
      'payment_rejected',
      'awaiting_receipt',
    ]);
    const validOrders = permittedOrders.filter((o) => !excluded.has(o.status));
    const totalSalesMinor = validOrders.reduce(
      (sum, o) => sum + Number(o.total_minor || 0),
      0,
    );
    const completedCount = permittedOrders.filter(
      (o) => o.status === 'completed',
    ).length;
    const pendingPayments = permittedOrders.filter(
      isOrderPaymentOutstanding,
    ).length;
    const cancelledCount = permittedOrders.filter((o) =>
      ['cancelled', 'payment_rejected'].includes(o.status),
    ).length;
    const activeCount = permittedOrders.filter(
      (o) =>
        ![
          'completed',
          'cancelled',
          'payment_rejected',
          'awaiting_receipt',
        ].includes(o.status),
    ).length;

    return {
      totalSalesMinor,
      totalOrders: permittedOrders.length,
      completedCount,
      pendingPayments,
      cancelledCount,
      activeCount,
    };
  }, [permittedOrders]);

  const last7Days = useMemo(() => {
    const tz = org?.timezone || 'Africa/Cairo';
    const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    const labelFmt = new Intl.DateTimeFormat(isArabic ? 'ar-EG' : 'en-US', {
      weekday: 'short',
      timeZone: tz,
    });
    const buckets: { key: string; label: string; minor: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      buckets.push({
        key: dayFmt.format(d),
        label: labelFmt.format(d),
        minor: 0,
      });
    }
    const excluded = new Set([
      'cancelled',
      'payment_rejected',
      'awaiting_receipt',
    ]);
    for (const o of permittedOrders) {
      if (excluded.has(o.status)) continue;
      const key = dayFmt.format(new Date(o.created_at));
      const b = buckets.find((x) => x.key === key);
      if (b) b.minor += Number(o.total_minor || 0);
    }
    return buckets.map((b) => ({
      label: b.label,
      value: Math.round(b.minor / 100),
      formattedValue: tr(money(b.minor)),
    }));
  }, [permittedOrders, org?.timezone, isArabic, tr, money]);

  const lowAlerts = useMemo(() => {
    const merged = [
      ...(outItems.data?.rows ?? []),
      ...(lowItems.data?.rows ?? []),
    ];
    return merged.slice(0, 4);
  }, [lowItems.data, outItems.data]);

  const lowCount = invOverview.data
    ? Number(invOverview.data.low_count || 0) +
      Number(invOverview.data.out_count || 0)
    : null;

  const recentOrders = permittedOrders.slice(0, 5);

  return (
    <div className="grid gap-5">
      <PageHeader
        icon="overview"
        title={label('نظرة عامة', 'Overview')}
        subtitle={label(
          'ملخص أداء متجرك وإدارة أعمال القهوة في بريق',
          'Summary of your store performance and Bareeq coffee operations',
        )}
      />

      {/* 5 KPI Cards */}
      {!!dueCounts.data?.length && (
        <NoticeBanner tone="warning" icon="info">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {label(
                'جرد شهري بانتظار المعالجة',
                'Monthly stock counts need attention',
              )}
              :{' '}
              {dueCounts.data
                .map((r) => `${r?.branch} (${r?.pending})`)
                .join(' · ')}
            </span>
            <UIButton
              size="xs"
              tone="secondary"
              onClick={() => setView('counts')}
            >
              {label('فتح الجرد', 'Open stock counts')}
            </UIButton>
          </div>
        </NoticeBanner>
      )}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard
          tone="brand"
          icon="coins"
          label={label('إجمالي المبيعات', 'Total Sales')}
          value={tr(money(stats.totalSalesMinor))}
          subtitle={label(
            'من الطلبات النشطة والمكتملة',
            'Active & completed orders',
          )}
          onClick={() => setView('reports')}
        />
        <StatCard
          icon="orders"
          label={label('الطلبات', 'Orders')}
          value={stats.totalOrders}
          subtitle={label('إجمالي الطلبات المسجلة', 'Recorded orders')}
          onClick={() => setView('orders')}
        />
        <StatCard
          icon="checkCircle"
          label={label('الطلبات المكتملة', 'Completed Orders')}
          value={stats.completedCount}
          subtitle={label('تم تسليمها بنجاح', 'Successfully fulfilled')}
          onClick={() => setView('orders')}
        />
        <StatCard
          icon="shieldCheck"
          tone={stats.pendingPayments > 0 ? 'warning' : 'default'}
          label={label('مدفوعات غير محصلة', 'Uncollected Payments')}
          value={stats.pendingPayments}
          subtitle={label('لم يتم تسجيل التحصيل', 'Collection not recorded')}
          onClick={() => setView('payments')}
        />
        <StatCard
          icon="inventory"
          tone={lowCount && lowCount > 0 ? 'danger' : 'default'}
          label={label('أصناف منخفضة المخزون', 'Low Stock Items')}
          value={lowCount === null ? '—' : lowCount}
          subtitle={label('منخفض أو نافد المخزون', 'Low or out of stock')}
          onClick={() => setView('inventory')}
          className="col-span-2 sm:col-span-1"
        />
      </section>

      {/* Middle 3-column bento row */}
      <section className="grid gap-4 lg:grid-cols-12">
        <SectionCard
          title={label('المبيعات خلال آخر 7 أيام', 'Sales Last 7 Days')}
          icon="reports"
          className="lg:col-span-5"
        >
          <AreaLineChart
            data={last7Days}
            emptyLabel={label(
              'لا توجد مبيعات مسجلة بعد',
              'No recorded sales yet',
            )}
          />
        </SectionCard>

        <SectionCard
          title={label('توزيع الطلبات', 'Orders Distribution')}
          icon="clock"
          className="lg:col-span-4"
        >
          <DonutChart
            centerValue={stats.totalOrders}
            centerLabel={label('طلب', 'Orders')}
            segments={[
              {
                label: label('مكتملة', 'Completed'),
                value: stats.completedCount,
                color: '#4B1519',
              },
              {
                label: label('قيد التنفيذ', 'In Progress'),
                value: stats.activeCount,
                color: '#B57B45',
              },
              {
                label: label('ملغاة', 'Cancelled'),
                value: stats.cancelledCount,
                color: '#D99B9B',
              },
            ]}
          />
        </SectionCard>

        <SectionCard
          title={label('إجراءات سريعة', 'Quick Actions')}
          icon="sparkles"
          className="lg:col-span-3"
        >
          <div className="grid grid-cols-2 gap-2.5">
            <UIButton
              tone="secondary"
              leadingIcon="plus"
              className="h-auto flex-col items-start gap-2 rounded-2xl p-3.5 text-start"
              onClick={() => setView('menu')}
            >
              <span className="text-xs font-bold">
                {label('إضافة منتج', 'Add Product')}
              </span>
            </UIButton>

            <UIButton
              tone="secondary"
              leadingIcon="payments"
              className="relative h-auto flex-col items-start gap-2 rounded-2xl p-3.5 text-start"
              onClick={() => setView('payments')}
            >
              {stats.pendingPayments > 0 && (
                <span className="absolute end-2.5 top-2.5 rounded-full bg-[#741F28] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {stats.pendingPayments}
                </span>
              )}
              <span className="text-xs font-bold">
                {label('سجل المدفوعات', 'Payment History')}
              </span>
            </UIButton>

            <UIButton
              tone="secondary"
              leadingIcon="inventory"
              className="h-auto flex-col items-start gap-2 rounded-2xl p-3.5 text-start"
              onClick={() => setView('inventory')}
            >
              <span className="text-xs font-bold">
                {label('إدارة المخزون', 'Manage Stock')}
              </span>
            </UIButton>

            <UIButton
              tone="secondary"
              leadingIcon="purchases"
              className="h-auto flex-col items-start gap-2 rounded-2xl p-3.5 text-start"
              onClick={() => setView('purchases')}
            >
              <span className="text-xs font-bold">
                {label('المشتريات', 'Purchases')}
              </span>
            </UIButton>
          </div>
        </SectionCard>
      </section>

      {/* Bottom 2-column row */}
      <section className="grid gap-4 lg:grid-cols-12">
        <SectionCard
          title={label('تنبيهات المخزون المنخفض', 'Low Stock Alerts')}
          icon="alertTriangle"
          iconTone="warning"
          className="lg:col-span-5"
          footer={
            <UIButton
              tone="quiet"
              size="xs"
              trailingIcon={isArabic ? 'arrowLeft' : 'arrowRight'}
              onClick={() => setView('inventory')}
            >
              {label('عرض جميع أصناف المخزون', 'View all stock items')}
            </UIButton>
          }
        >
          {lowAlerts.length === 0 ? (
            <p className="!m-0 py-6 text-center text-xs text-[#7A6E68]">
              {invScope
                ? label(
                    'جميع أصناف المخزون بمستوى آمن حاليًا.',
                    'All inventory items are currently at healthy levels.',
                  )
                : label(
                    'جاري تحميل بيانات المخزون…',
                    'Loading inventory alerts…',
                  )}
            </p>
          ) : (
            <div className="divide-y divide-[#EFE9E3]">
              {lowAlerts.map((item) => {
                const isOut = Number(item.available_quantity) <= 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AppImage fallbackIcon="package" size="sm" />
                      <div className="min-w-0">
                        <strong className="block truncate text-sm font-bold text-[#211613]">
                          {isArabic && item.name_ar ? item.name_ar : item.name}
                        </strong>
                        <span className="text-[11px] text-[#8A7D77]">
                          {item.sku}
                        </span>
                      </div>
                    </div>
                    <StatusBadge tone={isOut ? 'danger' : 'warning'} dot>
                      {label('متبقي', 'Left')}:{' '}
                      {formatQuantity(item.available_quantity, language)}{' '}
                      {item.base_unit}
                    </StatusBadge>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={label('أحدث الطلبات', 'Recent Orders')}
          icon="orders"
          className="lg:col-span-7"
          bodyClassName="!p-0"
          footer={
            <UIButton
              tone="quiet"
              size="xs"
              trailingIcon={isArabic ? 'arrowLeft' : 'arrowRight'}
              onClick={() => setView('orders')}
            >
              {label('عرض جميع الطلبات', 'View all orders')}
            </UIButton>
          }
        >
          <DataTable
            rows={recentOrders}
            className="!rounded-none !border-0 !shadow-none"
            onRowClick={(o) => {
              setSelected(o);
              setReceipt('');
            }}
            empty={label('لا توجد طلبات مسجلة بعد.', 'No orders recorded yet.')}
            columns={[
              {
                key: 'number',
                header: label('رقم الطلب', 'Order #'),
                cell: (o: any) => (
                  <strong className="text-[#741F28]">#{o.number}</strong>
                ),
              },
              {
                key: 'customer',
                header: label('العميل', 'Customer'),
                cell: (o: any) => o.customer_name || label('كاونتر', 'Counter'),
              },
              {
                key: 'items',
                header: label('المنتجات', 'Items'),
                cell: (o: any) =>
                  `${formatQuantity(o.order_items?.reduce((n: number, i: any) => n + i.quantity, 0) ?? 0, language)} ${label('منتج', 'items')}`,
              },
              {
                key: 'total',
                header: label('الإجمالي', 'Total'),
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
              {
                key: 'date',
                header: label('التاريخ', 'Date'),
                cell: (o: any) => (
                  <span className="text-xs text-[#7A6E68]">
                    {new Intl.DateTimeFormat(language, {
                      numberingSystem: 'latn',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(o.created_at))}
                  </span>
                ),
              },
            ]}
          />
        </SectionCard>
      </section>
    </div>
  );
}
