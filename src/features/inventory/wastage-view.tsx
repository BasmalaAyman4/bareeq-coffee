import { useMemo, useState } from 'react';
import { StockEntryForm, stockReasonLabel } from './stock-entry-form';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchInput } from '@/components/ui/search-input';
import { DataTable } from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/status-badge';
import { UIButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/modal';
import { DonutChart } from '@/components/ui/charts';
import { AppImage } from '@/components/ui/app-image';
import { useDebouncedSearch, useInventoryRead } from './hooks';
import { displayMoney, formatQuantity } from './format';
import {
  InventoryError,
  InventoryLoading,
  InventoryPager,
  useInventoryLabels,
} from './ui';
import type { InventoryItem, InventoryScope, Movement, Page } from './types';

export function WastageView({
  scope,
  headerActions,
}: {
  scope: InventoryScope;
  headerActions?: React.ReactNode;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const movements = useInventoryRead<Page<Movement>>(
    scope,
    'movements',
    page,
    useDebouncedSearch(search),
    null,
    'waste',
  );

  const money = (v: string | number) =>
    displayMoney(v, scope.organization.currency, language);

  const stats = useMemo(() => {
    const rows = movements.data?.rows ?? [];
    let totalCostMinor = 0;
    const byItem = new Map<
      string,
      { name: string; cost: number; qty: number; unit: string }
    >();

    for (const m of rows) {
      const absCost = Math.abs(Number(m.value_change_minor || 0));
      const absQty = Math.abs(Number(m.quantity_change || 0));
      totalCostMinor += absCost;
      const key = isArabic && m.name_ar ? m.name_ar : m.name;
      const prev = byItem.get(key) ?? {
        name: key,
        cost: 0,
        qty: 0,
        unit: m.base_unit,
      };
      prev.cost += absCost;
      prev.qty += absQty;
      byItem.set(key, prev);
    }

    const sorted = Array.from(byItem.values()).sort((a, b) => b.cost - a.cost);
    const topItem = sorted[0];

    const colors = ['#741F28', '#B57B45', '#D99B9B', '#8E7F78'];
    const segments = sorted.slice(0, 4).map((s, idx) => ({
      label: s.name,
      value: Math.round(s.cost / 100) || 1,
      color: colors[idx % colors.length],
    }));

    return {
      totalCostMinor,
      count: movements.data?.total ?? 0,
      topItem,
      segments,
    };
  }, [movements.data, isArabic]);

  return (
    <div className="grid gap-5">
      <PageHeader
        icon="wastage"
        title={label('الهالك', 'Wastage')}
        subtitle={label(
          'إدارة الهالك وخسائر المخزون وتتبع أسبابها وتكلفتها',
          'Track inventory wastage, spoilage, reasons, and recorded cost',
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {headerActions}
            <UIButton
              tone="primary"
              leadingIcon="plus"
              onClick={() => {
                setSavedNotice(false);
                setAddOpen(true);
              }}
            >
              {label('إضافة هالك', 'Record Wastage')}
            </UIButton>
          </div>
        }
      />

      {savedNotice && (
        <StatusBadge tone="success" icon="checkCircle">
          {label(
            'تم تسجيل الهالك وتحديث رصيد المخزون.',
            'Wastage recorded and stock updated.',
          )}
        </StatusBadge>
      )}

      {/* 4 KPI cards matching الهالك.png */}
      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          tone="danger"
          icon="coins"
          label={label('إجمالي تكلفة الهالك (الصفحة)', 'Wastage Cost (Page)')}
          value={money(stats.totalCostMinor)}
          subtitle={label(
            'بحسب متوسط التكلفة المسجلة',
            'At moving average cost',
          )}
        />
        <StatCard
          icon="fileText"
          label={label('سجلات الهالك', 'Wastage Records')}
          value={stats.count}
          subtitle={label('إجمالي العمليات المسجلة', 'Recorded entries')}
        />
        <StatCard
          icon="package"
          label={label('أكثر صنف به هالك', 'Top Wasted Item')}
          value={stats.topItem ? stats.topItem.name : '—'}
          subtitle={
            stats.topItem
              ? `${formatQuantity(stats.topItem.qty, language)} ${stats.topItem.unit} · ${money(stats.topItem.cost)}`
              : label('لا توجد بيانات بعد', 'No records yet')
          }
        />
        <SectionCard
          title={label('تفصيل الهالك حسب الصنف', 'Wastage Breakdown')}
          icon="reports"
          bodyClassName="!py-3"
        >
          {stats.segments.length ? (
            <DonutChart
              size={86}
              centerValue="100%"
              segments={stats.segments}
            />
          ) : (
            <p className="!m-0 py-4 text-center text-xs text-[#7A6E68]">
              {label('لا توجد سجلات بعد', 'No records yet')}
            </p>
          )}
        </SectionCard>
      </section>

      <FilterBar>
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
            'بحث في سجلات الهالك (الصنف، السبب)…',
            'Search wastage records (item, reason)…',
          )}
        />
        <UIButton
          tone="secondary"
          leadingIcon="refresh"
          loading={movements.isFetching}
          onClick={() => movements.refetch()}
        >
          {label('تحديث', 'Refresh')}
        </UIButton>
      </FilterBar>

      {movements.isPending ? (
        <InventoryLoading />
      ) : movements.isError ? (
        <InventoryError
          error={movements.error}
          retry={() => movements.refetch()}
        />
      ) : (
        <DataTable<Movement>
          rows={movements.data.rows}
          empty={label('لم تُسجّل حالات هالك بعد.', 'No wastage recorded yet.')}
          footer={
            <InventoryPager
              page={page}
              total={movements.data.total}
              onPage={setPage}
            />
          }
          mobileCard={(m) => (
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm text-[#211613]">
                  {isArabic && m.name_ar ? m.name_ar : m.name}
                </strong>
                <StatusBadge tone="danger">
                  {formatQuantity(m.quantity_change, language)} {m.base_unit}
                </StatusBadge>
              </div>
              <div className="flex items-center justify-between text-xs text-[#7A6E68]">
                <span>{stockReasonLabel(m.reason, label)}</span>
                <strong className="text-[#211613]">
                  {money(Math.abs(Number(m.value_change_minor || 0)))}
                </strong>
              </div>
              <span className="text-[11px] text-[#8A7D77]">
                {new Intl.DateTimeFormat(language, {
                  numberingSystem: 'latn',
                  timeZone: scope.organization.timezone,
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(m.created_at))}
              </span>
            </div>
          )}
          columns={[
            {
              key: 'item',
              header: label('الصنف', 'Item'),
              cell: (m) => (
                <div className="flex items-center gap-2.5">
                  <AppImage fallbackIcon="package" size="xs" />
                  <strong>{isArabic && m.name_ar ? m.name_ar : m.name}</strong>
                </div>
              ),
            },
            {
              key: 'qty',
              header: label('الكمية', 'Quantity'),
              cell: (m) => (
                <strong className="text-[#B42318]">
                  <bdi>
                    {formatQuantity(m.quantity_change, language)} {m.base_unit}
                  </bdi>
                </strong>
              ),
            },
            {
              key: 'reason',
              header: label('سبب الهالك', 'Reason'),
              cell: (m) => (
                <StatusBadge tone="warning">
                  {stockReasonLabel(m.reason, label)}
                </StatusBadge>
              ),
            },
            {
              key: 'cost',
              header: label('التكلفة', 'Cost'),
              cell: (m) => (
                <strong>
                  {money(Math.abs(Number(m.value_change_minor || 0)))}
                </strong>
              ),
            },
            {
              key: 'date',
              header: label('التاريخ', 'Date'),
              cell: (m) => (
                <span className="text-xs text-[#7A6E68]">
                  {new Intl.DateTimeFormat(language, {
                    numberingSystem: 'latn',
                    timeZone: scope.organization.timezone,
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }).format(new Date(m.created_at))}
                </span>
              ),
            },
          ]}
        />
      )}

      <Dialog
        open={addOpen}
        closeOnBackdrop={false}
        title={label('إضافة هالك جديد', 'Record Wastage')}
        onClose={() => setAddOpen(false)}
      >
        {addOpen && (
          <RecordWastageForm
            scope={scope}
            onCancel={() => setAddOpen(false)}
            onDone={() => {
              setAddOpen(false);
              setSavedNotice(true);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function RecordWastageForm({
  scope,
  onCancel,
  onDone,
}: {
  scope: InventoryScope;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { label, isArabic } = useInventoryLabels();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const query = useInventoryRead<Page<InventoryItem>>(
    scope,
    'items',
    page,
    useDebouncedSearch(search),
    null,
    'active',
  );
  if (selected)
    return (
      <div className="grid gap-3">
        <UIButton tone="secondary" onClick={() => setSelected(null)}>
          {label('اختيار صنف آخر', 'Choose another item')}
        </UIButton>
        <StockEntryForm
          key={selected.id}
          scope={scope}
          item={selected}
          kind="waste"
          onCancel={onCancel}
          onDone={onDone}
        />
      </div>
    );
  return (
    <div className="grid gap-3">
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
        placeholder={label('بحث عن صنف', 'Search inventory items')}
      />
      <InventoryError error={query.error} />
      {query.isPending ? (
        <InventoryLoading />
      ) : (
        <div className="grid gap-2">
          {query.data?.rows.map((item) => (
            <UIButton
              key={item.id}
              tone="secondary"
              onClick={() => setSelected(item)}
            >
              {isArabic && item.name_ar ? item.name_ar : item.name} —{' '}
              {formatQuantity(item.available_quantity)} {item.base_unit}
            </UIButton>
          ))}
        </div>
      )}
      <InventoryPager
        page={page}
        total={query.data?.total ?? 0}
        onPage={setPage}
      />
      <UIButton tone="secondary" onClick={onCancel}>
        {label('إلغاء', 'Cancel')}
      </UIButton>
    </div>
  );
}
