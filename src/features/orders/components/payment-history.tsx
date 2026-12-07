import { useMemo, useState } from 'react';
import { useI18n, useCopy } from '@/i18n/i18n-provider';
import { useMoney } from '@/i18n/use-money';
import { PageHeader } from '@/components/ui/page-header';
import { SectionCard } from '@/components/ui/section-card';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { DataTable, TablePagination } from '@/components/ui/table';
import {
  isPaymentCollected as collected,
  paymentRecord,
  statusLabel,
  statusTone,
} from '@/features/orders/order-display';
import type { DashboardController } from '@/features/dashboard/hooks/use-dashboard';

export function PaymentHistory({
  permittedOrders,
  orders,
}: Pick<DashboardController, 'permittedOrders' | 'orders'>) {
  const { isArabic } = useI18n(),
    money = useMoney();
  const tr = useCopy();
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  const [search, setSearch] = useState(''),
    [method, setMethod] = useState('all'),
    [branch, setBranch] = useState('all'),
    [collection, setCollection] = useState('all'),
    [page, setPage] = useState(1);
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
  const rows = useMemo(
    () =>
      permittedOrders.filter(
        (o) =>
          (method === 'all' || o.payment_method === method) &&
          (branch === 'all' || o.branch_id === branch) &&
          (collection === 'all' ||
            collected(o) === (collection === 'collected')) &&
          `${o.number} ${o.customer_name ?? ''}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
      ),
    [permittedOrders, method, branch, collection, search],
  );
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / 10)));
  return (
    <div className="grid gap-4">
      <PageHeader
        icon="payments"
        title={label('سجل المدفوعات', 'Payment history')}
        subtitle={label(
          'السجل التاريخي وحالة التحصيل الفعلية',
          'Historical records and actual collection status',
        )}
      />
      <SectionCard>
        <div className="flex flex-wrap gap-3">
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
            placeholder={label('بحث', 'Search')}
          />
          <Select
            value={method}
            onChange={(e) => {
              setMethod(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">{label('الكل', 'All methods')}</option>
            <option value="cash">{label('نقدي', 'Cash')}</option>
            <option value="instapay">InstaPay</option>
            <option value="card">{label('بطاقة', 'Card')}</option>
          </Select>
          <Select
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value);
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
            value={collection}
            onChange={(e) => {
              setCollection(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">
              {label('كل حالات التحصيل', 'All collection states')}
            </option>
            <option value="collected">{label('محصل', 'Collected')}</option>
            <option value="uncollected">
              {label('غير محصل', 'Uncollected')}
            </option>
          </Select>
        </div>
        <DataTable
          rows={rows.slice((current - 1) * 10, current * 10)}
          empty={
            orders.isPending
              ? label('جاري التحميل', 'Loading')
              : label('لا توجد مدفوعات', 'No payments')
          }
          columns={[
            {
              key: 'order',
              header: label('الطلب', 'Order'),
              cell: (o: any) => '#' + o.number,
            },
            {
              key: 'method',
              header: label('الطريقة', 'Method'),
              cell: (o: any) =>
                o.payment_method === 'instapay'
                  ? 'InstaPay'
                  : o.payment_method === 'cash'
                    ? label('نقدي', 'Cash')
                    : label('بطاقة', 'Card'),
            },
            {
              key: 'amount',
              header: label('قيمة الطلب', 'Order amount'),
              cell: (o: any) => money(o.total_minor, o.currency),
            },
            {
              key: 'collected',
              header: label('المبلغ المحصل', 'Collected amount'),
              cell: (o: any) =>
                money(
                  collected(o) ? (paymentRecord(o)?.amount_minor ?? 0) : 0,
                  o.currency,
                ),
            },
            {
              key: 'order_status',
              header: label('حالة الطلب', 'Order status'),
              cell: (o: any) => (
                <StatusBadge tone={statusTone(o.status, o)}>
                  {tr(statusLabel(o.status, o))}
                </StatusBadge>
              ),
            },
            {
              key: 'status',
              header: label('حالة التحصيل', 'Collection status'),
              cell: (o: any) => (
                <StatusBadge tone={collected(o) ? 'success' : 'neutral'}>
                  {collected(o)
                    ? label('محصل', 'Collected')
                    : label('غير محصل', 'Uncollected')}
                </StatusBadge>
              ),
            },
          ]}
          footer={
            <TablePagination
              page={current}
              total={rows.length}
              pageSize={10}
              onPage={setPage}
            />
          }
        />
      </SectionCard>
    </div>
  );
}
