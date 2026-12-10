import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { TextInput } from '@/components/ui/input';
import { CountDetailsSection } from '@/features/management/management-workspace';
import { isStaffAccessDenied } from '@/features/auth/hooks/staff-session-policy';
import { Dialog } from '@/components/ui/modal';
import { DataTable } from '@/components/ui/table';
import { Select } from '@/components/ui/select';
import { SearchInput } from '@/components/ui/search-input';
import { UIButton } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { FilterBar, FilterPills } from '@/components/ui/filter-bar';
import { StatusBadge } from '@/components/ui/status-badge';
import { NoticeBanner } from '@/components/ui/feedback';
import { AppImage } from '@/components/ui/app-image';
import { AppIcon } from '@/components/ui/icon';
import {
  useDebouncedSearch,
  useInventoryAccess,
  useInventoryRead,
  useInventoryItemSelection,
} from './hooks';
import {
  displayMoney,
  formatInventoryQuantity,
  formatUnitCostMinor,
  formatQuantity,
  fromMinor,
  unitLabel,
} from './format';
import { ItemForm, VendorForm } from './entity-forms';
import { PurchaseDetails } from './purchase-forms';
import { DirectPurchase } from './direct-purchase';
import { WastageView } from './wastage-view';
import { StockEntryForm, stockReasonLabel } from './stock-entry-form';
import {
  exportCsv,
  InventoryError,
  InventoryLoading,
  InventoryPager,
  statusBadgeTone,
  statusLabel,
  useInventoryLabels,
} from './ui';
import type {
  InventoryItem,
  InventoryScope,
  Movement,
  Overview,
  Page,
  Purchase,
  Vendor,
  VendorItem,
} from './types';

type View = 'items' | 'vendors' | 'purchases' | 'movements' | 'waste';

type Modal =
  | { kind: 'adjustment-picker' }
  | {
      kind: 'stock';
      item: InventoryItem;
      action: 'opening' | 'adjustment' | 'waste';
    }
  | { kind: 'supplier'; vendor: Vendor }
  | { kind: 'count'; id: string };

type FullPageForm =
  | { kind: 'purchase-create'; vendor?: Vendor }
  | { kind: 'purchase'; id: string }
  | { kind: 'item'; item?: InventoryItem }
  | { kind: 'vendor'; vendor?: Vendor };

export function InventoryWorkspace({
  userId,
  section,
  initialFilter = '',
}: {
  userId: string;
  section?: View;
  initialFilter?: string;
}) {
  const access = useInventoryAccess(userId);
  const [organizationId, setOrganizationId] = useState('');
  const [branchId, setBranchId] = useState('');
  const { label } = useInventoryLabels();

  if (access.isPending) return <InventoryLoading />;
  if (access.isError && (!access.data || isStaffAccessDenied(access.error)))
    return (
      <InventoryError error={access.error} retry={() => access.refetch()} />
    );

  const organization =
    access.data.find((o) => o.organization_id === organizationId) ||
    access.data[0];

  if (!organization) {
    return (
      <NoticeBanner tone="warning" icon="alertTriangle">
        {label(
          'إدارة المخزون غير مفعلة لهذا الحساب.',
          'Inventory management is not enabled for this account.',
        )}
      </NoticeBanner>
    );
  }

  const branch =
    organization.branches.find((b) => b.id === branchId) ||
    organization.branches[0];

  const scopeControls = (
    <div className="flex flex-wrap items-center gap-2">
      {access.data.length > 1 && (
        <Select
          aria-label={label('الشركة', 'Business')}
          leadingIcon="building"
          wrapperClassName="w-auto min-w-[12.5rem]"
          className="!h-10"
          value={organization.organization_id}
          onChange={(e) => {
            setOrganizationId(e.target.value);
            setBranchId('');
          }}
        >
          {access.data.map((o) => (
            <option key={o.organization_id} value={o.organization_id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
      {branch && (
        <Select
          aria-label={label('الفرع', 'Branch')}
          leadingIcon="store"
          wrapperClassName="w-auto min-w-[12.5rem]"
          className="!h-10"
          value={branch.id}
          onChange={(e) => setBranchId(e.target.value)}
        >
          {organization.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      )}
    </div>
  );

  if (!branch) {
    return (
      <NoticeBanner tone="warning" icon="alertTriangle">
        {label(
          'لا يوجد فرع متاح لهذا الحساب.',
          'No branch is available for this account.',
        )}
      </NoticeBanner>
    );
  }

  const scope: InventoryScope = { organization, branchId: branch.id, userId };

  if (section === 'waste') {
    return (
      <WastageView
        key={`${organization.organization_id}:${branch.id}:waste`}
        scope={scope}
        headerActions={scopeControls}
      />
    );
  }

  return (
    <InventoryPanel
      key={`${organization.organization_id}:${branch.id}`}
      scope={scope}
      section={section}
      initialFilter={initialFilter}
      scopeControls={scopeControls}
    />
  );
}

function InventoryPanel({
  scope,
  section,
  initialFilter = '',
  scopeControls,
}: {
  scope: InventoryScope;
  section?: View;
  initialFilter?: string;
  scopeControls: React.ReactNode;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const view = section ?? 'items';
  const [modal, setModal] = useState<Modal | null>(null);
  const [fullForm, setFullForm] = useState<FullPageForm | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(initialFilter);
  const [poStatusFilter, setPoStatusFilter] = useState('all');
  const [saved, setSaved] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [movementItem, setMovementItem] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const movementFilters = { p_from: from || null, p_to: to || null };
  const debouncedSearch = useDebouncedSearch(search);
  const movementItems = useInventoryItemSelection(scope, view === 'movements');

  const overviewQuery = useInventoryRead<Overview>(
    scope,
    'overview',
    1,
    '',
    null,
    '',
    view === 'items',
  );

  const query = useInventoryRead<
    Page<InventoryItem | Vendor | Purchase | Movement>
  >(
    scope,
    view,
    page,
    debouncedSearch,
    view === 'movements' ? movementItem || null : null,
    view === 'purchases' ? poStatusFilter : filter,
    !fullForm,
    view === 'movements' ? 'stock_movements_read' : 'inventory_read',
    view === 'movements' ? movementFilters : {},
  );

  function done() {
    setModal(null);
    setFullForm(null);
    setSaved(true);
  }

  const money = (value: string | number) =>
    displayMoney(value, scope.organization.currency, language);
  const reference = (m: Movement) =>
    m.count_id || m.purchase_id ? (
      <UIButton
        size="xs"
        tone="quiet"
        onClick={() => {
          if (m.count_id) setModal({ kind: 'count', id: m.count_id });
          else if (m.purchase_id)
            openFullForm({ kind: 'purchase', id: m.purchase_id });
        }}
      >
        {m.reference_label}
      </UIButton>
    ) : m.order_id ? (
      <a
        className="underline"
        href={`?order=${encodeURIComponent(m.order_id)}`}
      >
        {m.reference_label || `#${m.order_number}`}
      </a>
    ) : (
      '—'
    );
  const historicalBalance = (value: Movement['balance_before']) =>
    value == null
      ? label('غير مسجل', 'Not recorded')
      : formatQuantity(value, language);
  const movementReason = (m: Movement) =>
    m.count_id
      ? label('تسوية جرد المخزون', 'Stock count adjustment')
      : stockReasonLabel(m.reason, label);
  const exportMovements = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const all: Movement[] = [];
      for (let p = 1; ; p++) {
        const { data, error } = await supabase.rpc('stock_movements_read', {
          p_org: scope.organization.organization_id,
          p_branch: scope.branchId,
          p_page: p,
          p_search: debouncedSearch,
          p_id: movementItem || null,
          p_filter: filter,
          ...movementFilters,
        });
        if (error) throw error;
        const result = data as Page<Movement>;
        all.push(...result.rows);
        if (all.length >= result.total) break;
        if (!result.rows.length) throw new Error('Incomplete movement export');
      }
      exportCsv(
        'stock-movements.csv',
        [
          'Date',
          'Item',
          'Movement',
          'Quantity',
          'Unit',
          'Value (' + scope.organization.currency + ')',
          'Before',
          'After',
          'Reference',
          'Branch',
          'Employee',
          'Reason',
        ],
        all.map((m) => [
          m.created_at,
          isArabic && m.name_ar ? m.name_ar : m.name,
          statusLabel(m.kind, isArabic),
          m.quantity_change,
          unitLabel(m.base_unit, isArabic),
          fromMinor(m.value_change_minor, scope.organization.currency),
          m.balance_before ?? '',
          m.balance_after ?? '',
          m.reference_label ?? '',
          m.branch_name ?? '',
          m.actor_name ?? '',
          movementReason(m),
        ]),
      );
    } catch (error) {
      setExportError(error);
    } finally {
      setExporting(false);
    }
  };

  const openModal = (value: Modal) => {
    setSaved(false);
    setModal(value);
  };

  const openFullForm = (value: FullPageForm) => {
    setSaved(false);
    setFullForm(value);
  };

  if (fullForm?.kind === 'item') {
    return (
      <ItemForm
        scope={scope}
        item={fullForm.item}
        fullPage
        onCancel={() => setFullForm(null)}
        onDone={done}
      />
    );
  }

  if (fullForm?.kind === 'purchase-create') {
    return (
      <DirectPurchase
        scope={scope}
        vendor={fullForm.vendor}
        onCancel={() => setFullForm(null)}
        onDone={done}
      />
    );
  }

  if (fullForm?.kind === 'purchase') {
    return (
      <section className="grid gap-5">
        <PageHeader
          icon="purchases"
          title={label('تفاصيل الشراء', 'Purchase Details')}
          backAction={() => setFullForm(null)}
        />
        <SectionCard>
          <PurchaseDetails scope={scope} id={fullForm.id} />
        </SectionCard>
      </section>
    );
  }

  if (fullForm?.kind === 'vendor') {
    return (
      <VendorForm
        scope={scope}
        vendor={fullForm.vendor}
        fullPage
        onCancel={() => setFullForm(null)}
        onDone={done}
      />
    );
  }

  const headerMeta: Record<
    Exclude<View, 'waste'>,
    {
      title: string;
      subtitle: string;
      icon: Parameters<typeof PageHeader>[0]['icon'];
    }
  > = {
    items: {
      title: label('أصناف المخزون', 'Stock Items'),
      subtitle: label(
        'إدارة أصناف المخزون، متابعة الكميات، وحدود إعادة الطلب',
        'Manage raw materials, packaging, stock levels, and reorder thresholds',
      ),
      icon: 'inventory',
    },
    vendors: {
      title: label('الموردون', 'Vendors'),
      subtitle: label(
        'إدارة الموردين، الأصناف المرتبطة، وعروض الأسعار وشروط التوريد',
        'Manage suppliers, linked items, quoted prices, and payment terms',
      ),
      icon: 'vendors',
    },
    purchases: {
      title: label('المشتريات', 'Purchases'),
      subtitle: label(
        'إدارة أوامر الشراء واستلام المخزون الجزئي والكامل من الموردين',
        'Manage purchase orders and record partial or full stock receipts',
      ),
      icon: 'purchases',
    },
    movements: {
      title: label('حركات المخزون', 'Stock Movements'),
      subtitle: label(
        'سجل تفصيلي غير قابل للحذف لكافة حركات الأصناف في المخزون',
        'Immutable audit ledger of all inventory movements and adjustments',
      ),
      icon: 'movements',
    },
  };

  const currentMeta = headerMeta[view === 'waste' ? 'movements' : view];

  const modalTitle =
    modal?.kind === 'supplier'
      ? label('تفاصيل المورد', 'Supplier Details')
      : modal?.kind === 'adjustment-picker'
        ? label('تسوية المخزون', 'Stock Adjustment')
        : modal
          ? modal.kind === 'count'
            ? label('تفاصيل الجرد', 'Stock count details')
            : modal.kind === 'stock'
              ? statusLabel(modal.action, isArabic)
              : ''
          : '';

  return (
    <section className="grid gap-5">
      <PageHeader
        icon={currentMeta.icon}
        title={currentMeta.title}
        subtitle={currentMeta.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {scopeControls}
            {view === 'movements' && (
              <UIButton
                tone="secondary"
                leadingIcon="scale"
                onClick={() => openModal({ kind: 'adjustment-picker' })}
              >
                {label('تسوية المخزون', 'Stock Adjustment')}
              </UIButton>
            )}
            {view === 'items' && (
              <UIButton
                tone="primary"
                leadingIcon="plus"
                onClick={() => openFullForm({ kind: 'item' })}
              >
                {label('إضافة صنف', 'Add Item')}
              </UIButton>
            )}
            {view === 'vendors' && (
              <UIButton
                tone="primary"
                leadingIcon="plus"
                onClick={() => openFullForm({ kind: 'vendor' })}
              >
                {label('إضافة مورد', 'Add Supplier')}
              </UIButton>
            )}
            {view === 'purchases' && (
              <UIButton
                tone="primary"
                leadingIcon="plus"
                onClick={() => openFullForm({ kind: 'purchase-create' })}
              >
                {label('تسجيل عملية شراء جديدة', 'Record New Purchase')}
              </UIButton>
            )}
          </div>
        }
      />

      {saved && (
        <NoticeBanner tone="success" icon="checkCircle">
          {label('تم حفظ العملية بنجاح.', 'Operation saved successfully.')}
        </NoticeBanner>
      )}

      {/* KPI Summary Strips per section */}
      {view === 'items' && overviewQuery.data && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            icon="coins"
            label={label('قيمة المخزون', 'Inventory Value')}
            value={money(overviewQuery.data.value_minor)}
            onClick={() => {
              setFilter('');
              setPage(1);
            }}
          />
          <StatCard
            icon="package"
            label={label('إجمالي الأصناف النشطة', 'Active Items')}
            value={overviewQuery.data.item_count}
            active={filter === 'active'}
            onClick={() => {
              setFilter('active');
              setPage(1);
            }}
          />
          <StatCard
            tone="warning"
            icon="alertTriangle"
            label={label('منخفض المخزون', 'Low Stock')}
            value={overviewQuery.data.low_count}
            active={filter === 'low'}
            onClick={() => {
              setFilter('low');
              setPage(1);
            }}
          />
          <StatCard
            tone="danger"
            icon="xCircle"
            label={label('نافد من المخزون', 'Out of Stock')}
            value={overviewQuery.data.out_count}
            active={filter === 'out'}
            onClick={() => {
              setFilter('out');
              setPage(1);
            }}
          />
        </section>
      )}

      {view === 'vendors' && query.data && (
        <VendorsSummary
          rows={query.data.rows as Vendor[]}
          total={query.data.total}
        />
      )}

      {view === 'purchases' && query.data && (
        <PurchasesSummary
          rows={query.data.rows as Purchase[]}
          total={query.data.total}
          activeFilter={poStatusFilter}
          onSelectFilter={(status) => {
            setPoStatusFilter(status);
            setPage(1);
          }}
        />
      )}

      {view === 'movements' && query.data && (
        <MovementsSummary
          rows={query.data.rows as Movement[]}
          scope={scope}
          netValue={query.data.net_value_minor}
        />
      )}

      {/* Filter Bar */}
      <FilterBar
        pills={
          view === 'items' ? (
            <FilterPills
              value={filter}
              onChange={(v) => {
                setFilter(v);
                setPage(1);
              }}
              options={[
                { id: '', label: label('الكل', 'All') },
                { id: 'active', label: label('متوفر / نشط', 'Active') },
                {
                  id: 'low',
                  label: label('منخفض', 'Low Stock'),
                  icon: 'alertTriangle',
                },
                {
                  id: 'out',
                  label: label('نافد', 'Out of Stock'),
                  icon: 'xCircle',
                },
                { id: 'inactive', label: label('غير نشط', 'Inactive') },
              ]}
            />
          ) : view === 'purchases' ? (
            <FilterPills
              value={poStatusFilter}
              onChange={(status) => {
                setPoStatusFilter(status);
                setPage(1);
              }}
              options={[
                { id: 'all', label: label('الكل', 'All') },
                {
                  id: 'pending',
                  label: label('طلبات شراء معلّقة', 'Pending orders'),
                },
                { id: 'draft', label: statusLabel('draft', isArabic) },
                { id: 'ordered', label: statusLabel('ordered', isArabic) },
                {
                  id: 'partially_received',
                  label: statusLabel('partially_received', isArabic),
                },
                {
                  id: 'received',
                  label: statusLabel('received', isArabic),
                },
                {
                  id: 'cancelled',
                  label: statusLabel('cancelled', isArabic),
                },
              ]}
            />
          ) : undefined
        }
      >
        <SearchInput
          value={search}
          maxLength={120}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          onClear={() => {
            setSearch('');
            setPage(1);
          }}
          placeholder={
            view === 'items'
              ? label(
                  'بحث في أصناف المخزون (الاسم، SKU، الفئة)…',
                  'Search stock items (name, SKU, category)…',
                )
              : view === 'vendors'
                ? label(
                    'بحث عن مورد (الاسم، شخص التواصل، الهاتف)…',
                    'Search vendors (name, contact, phone)…',
                  )
                : view === 'purchases'
                  ? label(
                      'بحث في المشتريات (رقم الشراء، المورد، المرجع)…',
                      'Search purchases (PO #, vendor, reference)…',
                    )
                  : label(
                      'بحث في حركات المخزون (الصنف، الكود، رقم الطلب، السبب)…',
                      'Search movements (item, SKU, order reference, reason)…',
                    )
          }
        />

        {view === 'movements' && (
          <>
            <TextInput
              type="date"
              aria-label={label('من تاريخ', 'From date')}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
            <TextInput
              type="date"
              aria-label={label('إلى تاريخ', 'To date')}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
            <Select
              aria-label={label('الصنف', 'Item')}
              value={movementItem}
              onChange={(e) => {
                setMovementItem(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{label('كل الأصناف', 'All items')}</option>
              {movementItems.data?.map((i) => (
                <option key={i.id} value={i.id}>
                  {isArabic && i.name_ar ? i.name_ar : i.name}
                </option>
              ))}
            </Select>
          </>
        )}
        {view === 'movements' && (
          <Select
            wrapperClassName="lg:w-56"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{label('كل الحركات', 'All movements')}</option>
            {[
              'opening',
              'purchase_receipt',
              'purchase_return',
              'order_consumption',
              'waste',
              'adjustment',
            ].map((s) => (
              <option key={s} value={s}>
                {statusLabel(s, isArabic)}
              </option>
            ))}
          </Select>
        )}

        <UIButton
          tone="secondary"
          leadingIcon="refresh"
          loading={query.isFetching}
          onClick={() => query.refetch()}
        >
          {label('تحديث', 'Refresh')}
        </UIButton>
      </FilterBar>

      {query.isPending ? (
        <InventoryLoading />
      ) : query.isError ? (
        <InventoryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <>
          {view === 'items' && (
            <DataTable<InventoryItem>
              title={label('أصناف المخزون', 'Stock Items')}
              count={query.data.total}
              rows={query.data.rows as InventoryItem[]}
              empty={label(
                'لا توجد أصناف. ابدئي بإضافة الخامات والعبوات.',
                'No items yet. Add your ingredients and packaging.',
              )}
              footer={
                <InventoryPager
                  page={page}
                  total={query.data.total}
                  onPage={setPage}
                />
              }
              mobileCard={(i) => {
                const avail = Number(i.available_quantity);
                const min = Number(i.minimum_quantity);
                const tone = !i.active
                  ? 'neutral'
                  : avail <= 0
                    ? 'danger'
                    : avail <= min
                      ? 'warning'
                      : 'success';
                const statusText = !i.active
                  ? label('غير نشط', 'Inactive')
                  : avail <= 0
                    ? label('نافد', 'Out')
                    : avail <= min
                      ? label('منخفض', 'Low')
                      : label('متوفر', 'Available');
                return (
                  <div className="grid gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <AppImage fallbackIcon="package" size="sm" />
                        <div>
                          <strong className="block text-sm text-[#211613]">
                            {isArabic && i.name_ar ? i.name_ar : i.name}
                          </strong>
                          <span className="text-xs text-[#7A6E68]">
                            {i.sku} ·{' '}
                            {formatInventoryQuantity(
                              i.available_quantity,
                              i.base_unit,
                              language,
                            )}
                          </span>
                        </div>
                      </div>
                      <StatusBadge tone={tone} dot>
                        {statusText}
                      </StatusBadge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="me-auto text-xs text-[#7A6E68]">
                        {label('محجوز', 'Reserved')}{' '}
                        <bdi>
                          {formatInventoryQuantity(
                            i.reserved_quantity,
                            i.base_unit,
                            language,
                          )}
                        </bdi>
                        {' · '}
                        {label('حد إعادة الطلب', 'Reorder level')}{' '}
                        <bdi>
                          {formatInventoryQuantity(
                            i.minimum_quantity,
                            i.base_unit,
                            language,
                          )}
                        </bdi>
                      </span>
                      <UIButton
                        size="xs"
                        tone="secondary"
                        leadingIcon="edit"
                        onClick={() => openFullForm({ kind: 'item', item: i })}
                      >
                        {label('تعديل', 'Edit')}
                      </UIButton>
                    </div>
                  </div>
                );
              }}
              columns={[
                {
                  key: 'name',
                  header: label('الصنف', 'Item'),
                  cell: (i) => (
                    <div className="flex items-center gap-3">
                      <AppImage fallbackIcon="package" size="sm" />
                      <div>
                        <strong className="block text-[#211613]">
                          {isArabic && i.name_ar ? i.name_ar : i.name}
                        </strong>
                        <span className="text-xs text-[#8A7D77]">{i.sku}</span>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'category',
                  header: label('الفئة', 'Category'),
                  cell: (i) => (
                    <StatusBadge tone="neutral">
                      {i.category || label('عام', 'General')}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'available',
                  header: label('المتاح / المحجوز', 'Available / Reserved'),
                  cell: (i) => (
                    <div>
                      <strong className="block">
                        {formatInventoryQuantity(
                          i.available_quantity,
                          i.base_unit,
                          language,
                        )}
                      </strong>
                      <span className="text-xs text-[#8A7D77]">
                        {label('محجوز', 'Reserved')}:{' '}
                        {formatInventoryQuantity(
                          i.reserved_quantity,
                          i.base_unit,
                          language,
                        )}
                      </span>
                    </div>
                  ),
                },
                {
                  key: 'min',
                  header: label('الحد الأدنى', 'Min Stock'),
                  cell: (i) => (
                    <span>
                      {formatInventoryQuantity(
                        i.minimum_quantity,
                        i.base_unit,
                        language,
                      )}
                    </span>
                  ),
                },
                {
                  key: 'value',
                  header: label('قيمة المخزون', 'Stock Value'),
                  cell: (i) => <strong>{money(i.value_minor)}</strong>,
                },
                {
                  key: 'status',
                  header: label('حالة المخزون', 'Status'),
                  cell: (i) => {
                    const avail = Number(i.available_quantity);
                    const min = Number(i.minimum_quantity);
                    const tone = !i.active
                      ? 'neutral'
                      : avail <= 0
                        ? 'danger'
                        : avail <= min
                          ? 'warning'
                          : 'success';
                    const statusText = !i.active
                      ? label('غير نشط', 'Inactive')
                      : avail <= 0
                        ? label('نافد', 'Out')
                        : avail <= min
                          ? label('منخفض', 'Low')
                          : label('متوفر', 'Available');
                    return (
                      <StatusBadge tone={tone} dot>
                        {statusText}
                      </StatusBadge>
                    );
                  },
                },
                {
                  key: 'actions',
                  header: label('الإجراءات', 'Actions'),
                  align: 'end',
                  cell: (i) => (
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <UIButton
                        size="icon"
                        tone="secondary"
                        leadingIcon="edit"
                        title={label('تعديل', 'Edit')}
                        aria-label={label('تعديل', 'Edit')}
                        className="size-8 rounded-lg"
                        onClick={() => openFullForm({ kind: 'item', item: i })}
                      />
                    </div>
                  ),
                },
              ]}
            />
          )}

          {view === 'vendors' && (
            <div className="grid gap-5">
              <DataTable<Vendor>
                title={label('الموردون', 'Suppliers')}
                count={query.data.total}
                rows={query.data.rows as Vendor[]}
                onRowClick={(v) => openModal({ kind: 'supplier', vendor: v })}
                empty={label(
                  'أضيفي أول مورد للخامات أو العبوات.',
                  'Add your first ingredient or packaging vendor.',
                )}
                footer={
                  <InventoryPager
                    page={page}
                    total={query.data.total}
                    onPage={setPage}
                  />
                }
                mobileCard={(v) => (
                  <div className="grid gap-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="block text-sm text-[#211613]">
                          {v.name}
                        </strong>
                        <span className="text-xs text-[#7A6E68]">
                          {v.contact || '—'} · <bdi>{v.phone || '—'}</bdi>
                        </span>
                      </div>
                      <StatusBadge dot tone={v.active ? 'success' : 'danger'}>
                        {v.active
                          ? label('نشط', 'Active')
                          : label('غير نشط', 'Inactive')}
                      </StatusBadge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <UIButton
                        size="xs"
                        tone="secondary"
                        leadingIcon="eye"
                        onClick={() =>
                          openModal({ kind: 'supplier', vendor: v })
                        }
                      >
                        {label('التفاصيل', 'Details')}
                      </UIButton>
                      <UIButton
                        size="xs"
                        tone="secondary"
                        leadingIcon="edit"
                        onClick={() =>
                          openFullForm({ kind: 'vendor', vendor: v })
                        }
                      >
                        {label('تعديل', 'Edit')}
                      </UIButton>
                      {v.active && scope.organization.procurement && (
                        <UIButton
                          size="xs"
                          tone="primary"
                          onClick={() =>
                            openFullForm({
                              kind: 'purchase-create',
                              vendor: v,
                            })
                          }
                        >
                          {label('شراء جديد', 'New Purchase')}
                        </UIButton>
                      )}
                    </div>
                  </div>
                )}
                columns={[
                  {
                    key: 'name',
                    header: label('المورد', 'Supplier'),
                    cell: (v) => (
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex size-9 items-center justify-center rounded-xl bg-[#F7ECE9] text-[#741F28]">
                          <AppIcon name="building" size={16} />
                        </span>
                        <div>
                          <strong className="block text-[#211613]">
                            {v.name}
                          </strong>
                          <span className="text-xs text-[#8A7D77]">
                            {v.payment_terms || label('غير محدد', 'No terms')}
                          </span>
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'contact',
                    header: label('شخص التواصل', 'Contact'),
                    cell: (v) => v.contact || '—',
                  },
                  {
                    key: 'phone',
                    header: label('رقم الهاتف', 'Phone'),
                    cell: (v) => <bdi>{v.phone || '—'}</bdi>,
                  },
                  {
                    key: 'items',
                    header: label('عدد الأصناف', 'Items'),
                    align: 'center',
                    cell: (v) => <strong>{v.item_count}</strong>,
                  },
                  {
                    key: 'status',
                    header: label('الحالة', 'Status'),
                    cell: (v) => (
                      <StatusBadge dot tone={v.active ? 'success' : 'danger'}>
                        {v.active
                          ? label('نشط', 'Active')
                          : label('غير نشط', 'Inactive')}
                      </StatusBadge>
                    ),
                  },
                  {
                    key: 'actions',
                    header: label('الإجراءات', 'Actions'),
                    align: 'end',
                    cell: (v) => (
                      <div
                        className="inline-flex items-center justify-end gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <UIButton
                          size="icon"
                          tone="secondary"
                          leadingIcon="eye"
                          className="size-8 rounded-lg"
                          title={label('عرض التفاصيل', 'View details')}
                          onClick={() =>
                            openModal({ kind: 'supplier', vendor: v })
                          }
                        />
                        <UIButton
                          size="icon"
                          tone="secondary"
                          leadingIcon="edit"
                          className="size-8 rounded-lg"
                          title={label('تعديل', 'Edit')}
                          onClick={() =>
                            openFullForm({ kind: 'vendor', vendor: v })
                          }
                        />
                        {v.active && (
                          <>
                            {scope.organization.procurement && (
                              <UIButton
                                size="xs"
                                tone="primary"
                                onClick={() =>
                                  openFullForm({
                                    kind: 'purchase-create',
                                    vendor: v,
                                  })
                                }
                              >
                                {label('شراء جديد', 'New Purchase')}
                              </UIButton>
                            )}
                          </>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {view === 'purchases' && (
            <PurchasesTableSection
              scope={scope}
              rows={query.data.rows as Purchase[]}
              total={query.data.total}
              page={page}
              onPage={setPage}
              onDetails={(id) => openFullForm({ kind: 'purchase', id })}
            />
          )}

          {view === 'movements' && (
            <DataTable<Movement>
              title={label('حركات المخزون', 'Stock Movements')}
              count={query.data.total}
              headerActions={
                <div className="flex flex-wrap gap-2">
                  <UIButton
                    size="xs"
                    tone="secondary"
                    leadingIcon="printer"
                    onClick={() => window.print()}
                  >
                    {label('طباعة', 'Print')}
                  </UIButton>
                  <UIButton
                    size="xs"
                    tone="secondary"
                    leadingIcon="download"
                    loading={exporting}
                    onClick={exportMovements}
                  >
                    {label('تصدير كل النتائج', 'Export all filtered records')}
                  </UIButton>
                </div>
              }
              rows={query.data.rows as Movement[]}
              empty={label(
                'لم تُسجّل حركات مخزون بعد.',
                'No stock movements recorded yet.',
              )}
              footer={
                <InventoryPager
                  page={page}
                  total={query.data.total}
                  onPage={setPage}
                />
              }
              mobileCard={(m) => {
                const qty = Number(m.quantity_change);
                return (
                  <div className="grid gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="block text-sm text-[#211613]">
                          {isArabic && m.name_ar ? m.name_ar : m.name}
                        </strong>
                        <span className="text-xs text-[#7A6E68]">
                          {new Intl.DateTimeFormat(language, {
                            numberingSystem: 'latn',
                            timeZone: scope.organization.timezone,
                            dateStyle: 'short',
                            timeStyle: 'short',
                          }).format(new Date(m.created_at))}
                        </span>
                      </div>
                      <strong
                        className={
                          qty >= 0 ? 'text-[#1B6E3E]' : 'text-[#B42318]'
                        }
                      >
                        <bdi>
                          {qty > 0
                            ? `+${formatQuantity(m.quantity_change, language)}`
                            : formatQuantity(m.quantity_change, language)}{' '}
                          {unitLabel(m.base_unit, isArabic)}
                        </bdi>
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge tone={statusBadgeTone(m.kind)}>
                        {statusLabel(m.kind, isArabic)}
                      </StatusBadge>
                      <span className="truncate text-xs text-[#6D5F59]">
                        {movementReason(m)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 text-xs">
                      <span>{m.branch_name}</span>
                      <strong>{money(m.value_change_minor)}</strong>
                    </div>
                    <div className="grid gap-1 text-xs">
                      {reference(m)}
                      <span>
                        {historicalBalance(m.balance_before)} →{' '}
                        {historicalBalance(m.balance_after)}
                      </span>
                      <span>{m.actor_name || '—'}</span>
                    </div>
                  </div>
                );
              }}
              columns={[
                {
                  key: 'date',
                  header: label('التاريخ والوقت', 'Date & Time'),
                  cell: (m) => (
                    <span className="text-xs text-[#6D5F59]">
                      {new Intl.DateTimeFormat(language, {
                        numberingSystem: 'latn',
                        timeZone: scope.organization.timezone,
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(m.created_at))}
                    </span>
                  ),
                },
                {
                  key: 'name',
                  header: label('الصنف', 'Item'),
                  cell: (m) => (
                    <strong>
                      {isArabic && m.name_ar ? m.name_ar : m.name}
                    </strong>
                  ),
                },
                {
                  key: 'kind',
                  header: label('نوع الحركة', 'Movement Type'),
                  cell: (m) => (
                    <StatusBadge tone={statusBadgeTone(m.kind)}>
                      {statusLabel(m.kind, isArabic)}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'quantity',
                  header: label('التغيير في الكمية', 'Quantity Change'),
                  cell: (m) => {
                    const qty = Number(m.quantity_change);
                    return (
                      <strong
                        className={
                          qty >= 0 ? 'text-[#1B6E3E]' : 'text-[#B42318]'
                        }
                      >
                        <bdi>
                          {qty > 0
                            ? `+${formatQuantity(m.quantity_change, language)}`
                            : formatQuantity(m.quantity_change, language)}
                        </bdi>
                      </strong>
                    );
                  },
                },
                {
                  key: 'unit',
                  header: label('الوحدة', 'Unit'),
                  cell: (m) => unitLabel(m.base_unit, isArabic),
                },
                {
                  key: 'value',
                  header: label('تغيّر القيمة', 'Value Change'),
                  cell: (m) => (
                    <strong
                      className={
                        Number(m.value_change_minor) < 0
                          ? 'text-[#B42318]'
                          : 'text-[#1B6E3E]'
                      }
                    >
                      <bdi>
                        {Number(m.value_change_minor) > 0 ? '+' : ''}
                        {money(m.value_change_minor)}
                      </bdi>
                    </strong>
                  ),
                },
                {
                  key: 'reference',
                  header: label('رقم الطلب / الفرع', 'Order / Branch'),
                  cell: (m) => <div className="text-xs">{m.branch_name}</div>,
                },
                {
                  key: 'audit',
                  header: label(
                    'المرجع والرصيد والموظف',
                    'Reference / Balances / Employee',
                  ),
                  cell: (m) => (
                    <div className="grid gap-1 text-xs">
                      {reference(m)}
                      <span>
                        {historicalBalance(m.balance_before)} →{' '}
                        {historicalBalance(m.balance_after)}
                      </span>
                      <span>{m.actor_name || '—'}</span>
                    </div>
                  ),
                },
                {
                  key: 'reason',
                  header: label('ملاحظات / السبب', 'Reason'),
                  cell: (m) => (
                    <span className="text-xs text-[#5A4E48]">
                      {movementReason(m)}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </>
      )}
      {view === 'items' && (
        <details className="rounded-2xl border border-solid border-[#E7DFD8] bg-white p-4">
          <summary className="cursor-pointer font-semibold text-[#4B1519]">
            {label('إدارة المخزون المتقدمة', 'Advanced Inventory')}
          </summary>
          <div className="mt-3">
            <InventoryReconciliation scope={scope} />
          </div>
        </details>
      )}

      <InventoryError error={exportError} />
      <Dialog
        open={!!modal}
        closeOnBackdrop={false}
        title={modalTitle}
        size={modal?.kind === 'supplier' ? 'xl' : 'lg'}
        onClose={() => setModal(null)}
      >
        {modal?.kind === 'supplier' && (
          <SupplierDetails
            scope={scope}
            vendor={modal.vendor}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.kind === 'adjustment-picker' && (
          <div className="grid gap-3">
            {movementItems.isPending && <InventoryLoading />}
            <InventoryError error={movementItems.error} />
            <Select
              aria-label={label(
                'اختر صنفًا للتسوية',
                'Select an item to adjust',
              )}
              value=""
              onChange={(event) => {
                const item = movementItems.data?.find(
                  (row) => row.id === event.target.value && row.active,
                );
                if (item)
                  openModal({ kind: 'stock', action: 'adjustment', item });
              }}
            >
              <option value="" disabled>
                {label('اختر صنفًا للتسوية', 'Select an item to adjust')}
              </option>
              {movementItems.data
                ?.filter((item) => item.active)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {isArabic && item.name_ar ? item.name_ar : item.name} (
                    {item.sku})
                  </option>
                ))}
            </Select>
          </div>
        )}
        {modal?.kind === 'stock' && (
          <StockEntryForm
            key={`${modal.item.id}:${modal.action}`}
            scope={scope}
            item={modal.item}
            kind={modal.action}
            onCancel={() => setModal(null)}
            onDone={done}
          />
        )}
        {modal?.kind === 'count' && (
          <CountDetailsSection
            scope={scope}
            id={modal.id}
            onClose={() => setModal(null)}
          />
        )}
      </Dialog>
    </section>
  );
}

function VendorsSummary({ rows, total }: { rows: Vendor[]; total: number }) {
  const { label } = useInventoryLabels();
  const inactiveCount = rows.filter((v) => !v.active).length;
  const totalQuotes = rows.reduce((s, v) => s + Number(v.item_count || 0), 0);

  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <StatCard
        icon="vendors"
        label={label('إجمالي الموردين', 'Total Suppliers')}
        value={total}
      />
      <StatCard
        tone="warning"
        icon="xCircle"
        label={label('موردون غير نشطين (الصفحة)', 'Inactive (Page)')}
        value={inactiveCount}
      />
      <StatCard
        tone="brand"
        icon="tag"
        label={label('أصناف مرتبطة (الصفحة)', 'Linked Items (Page)')}
        value={totalQuotes}
        className="col-span-2 lg:col-span-1"
      />
    </section>
  );
}

function SupplierDetails({
  scope,
  vendor,
  onClose,
}: {
  scope: InventoryScope;
  vendor: Vendor;
  onClose: () => void;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const { currency, organization_id: org } = scope.organization;
  const items = useQuery({
    queryKey: [
      'inventory',
      scope.userId,
      org,
      scope.branchId,
      'supplier-details',
      vendor.id,
    ],
    async queryFn() {
      const rows: (VendorItem & {
        sku?: string;
        preferred?: boolean;
        enabled?: boolean;
      })[] = [];
      for (let page = 1; ; page++) {
        const { data, error } = await supabase.rpc('inventory_read', {
          p_org: org,
          p_branch: scope.branchId,
          p_view: 'vendor_items_edit',
          p_page: page,
          p_id: vendor.id,
        });
        if (error) throw error;
        const result = data as Page<(typeof rows)[number]>;
        rows.push(...result.rows);
        if (rows.length >= result.total)
          return rows.filter((row) => row.enabled !== false);
        if (!result.rows.length)
          throw new Error('Incomplete supplier item list');
      }
    },
  });
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <strong>{vendor.name}</strong>
        <StatusBadge tone={vendor.active ? 'success' : 'neutral'}>
          {label(
            vendor.active ? 'نشط' : 'غير نشط',
            vendor.active ? 'Active' : 'Inactive',
          )}
        </StatusBadge>
      </div>
      <dl className="grid gap-3 rounded-xl bg-[#FAF7F4] p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {[
          [label('جهة الاتصال', 'Contact person'), vendor.contact],
          [label('الهاتف', 'Phone number'), vendor.phone],
          [label('البريد الإلكتروني', 'Email address'), vendor.email],
          [label('العنوان', 'Address'), vendor.address],
          [label('شروط الدفع', 'Payment terms'), vendor.payment_terms],
          [
            label('الأصناف المرتبطة', 'Linked inventory items'),
            formatQuantity(items.data?.length ?? vendor.item_count, language),
          ],
          [label('ملاحظات', 'Notes'), vendor.notes],
        ].map(([caption, value]) => (
          <div key={caption} className="min-w-0">
            <dt className="text-xs font-bold text-[#7A6E68]">{caption}</dt>
            <dd className="!m-0 break-words whitespace-pre-wrap">
              <bdi>{value || '—'}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {items.isPending ? (
        <InventoryLoading />
      ) : items.isError ? (
        <InventoryError error={items.error} retry={() => items.refetch()} />
      ) : (
        <DataTable
          rows={items.data}
          getRowKey={(row) => row.item_id}
          empty={label('لا توجد أصناف مرتبطة', 'No linked inventory items')}
          columns={[
            {
              key: 'item',
              header: label('الصنف', 'Inventory item'),
              cell: (row) => (
                <>
                  {isArabic && row.name_ar ? row.name_ar : row.name}
                  <small className="block">
                    <bdi>{row.sku}</bdi>
                  </small>
                </>
              ),
            },
            {
              key: 'package',
              header: label('عبوة الشراء', 'Purchase package'),
              cell: (row) => (
                <>
                  {row.purchase_label}
                  <small className="block">
                    <bdi>
                      {formatQuantity(row.pack_size, language, 6)}{' '}
                      {unitLabel(row.unit_id, isArabic, 'full')}
                    </bdi>
                  </small>
                </>
              ),
            },
            {
              key: 'price',
              header: label('سعر العبوة', 'Package price'),
              cell: (row) => (
                <bdi>
                  {displayMoney(row.quoted_cost_minor, currency, language)}
                </bdi>
              ),
            },
            {
              key: 'unit-cost',
              header: label('التكلفة لكل وحدة', 'Cost per unit'),
              cell: (row) => (
                <bdi>
                  {Number(row.pack_size) > 0
                    ? formatUnitCostMinor(
                        Number(row.quoted_cost_minor) / Number(row.pack_size),
                        currency,
                        language,
                      )
                    : '—'}
                </bdi>
              ),
            },
            {
              key: 'preferred',
              header: label('مورد مفضل', 'Preferred supplier'),
              cell: (row) =>
                row.preferred ? label('نعم', 'Yes') : label('لا', 'No'),
            },
          ]}
        />
      )}
      <div className="flex justify-end">
        <UIButton tone="secondary" onClick={onClose}>
          {label('إغلاق', 'Close')}
        </UIButton>
      </div>
    </div>
  );
}

function PurchasesSummary({
  rows,
  total,
  activeFilter,
  onSelectFilter,
}: {
  rows: Purchase[];
  total: number;
  activeFilter: string;
  onSelectFilter: (f: string) => void;
}) {
  const { label } = useInventoryLabels();
  const count = (status: string) =>
    rows.filter((r) => r.status === status).length;

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard
        icon="purchases"
        label={label('إجمالي المشتريات', 'Total Purchases')}
        value={total}
        active={activeFilter === 'all'}
        onClick={() => onSelectFilter('all')}
      />
      <StatCard
        icon="vendors"
        label={label('تم طلبها (الصفحة)', 'Ordered (Page)')}
        value={count('ordered')}
        active={activeFilter === 'ordered'}
        onClick={() => onSelectFilter('ordered')}
      />
      <StatCard
        tone="warning"
        icon="package"
        label={label('مستلمة جزئيًا', 'Partially Received')}
        value={count('partially_received')}
        active={activeFilter === 'partially_received'}
        onClick={() => onSelectFilter('partially_received')}
      />
      <StatCard
        tone="success"
        icon="checkCircle"
        label={label('مستلمة', 'Received')}
        value={count('received')}
        active={activeFilter === 'received'}
        onClick={() => onSelectFilter('received')}
      />
      <StatCard
        tone="danger"
        icon="xCircle"
        label={label('ملغاة', 'Cancelled')}
        value={count('cancelled')}
        active={activeFilter === 'cancelled'}
        onClick={() => onSelectFilter('cancelled')}
        className="col-span-2 sm:col-span-1"
      />
    </section>
  );
}

function PurchasesTableSection({
  scope,
  rows,
  total,
  page,
  onPage,
  onDetails,
}: {
  scope: InventoryScope;
  rows: Purchase[];
  total: number;
  page: number;
  onPage: (p: number) => void;
  onDetails: (id: string) => void;
}) {
  const { label, language, isArabic } = useInventoryLabels();
  const date = new Intl.DateTimeFormat(language, {
    numberingSystem: 'latn',
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  return (
    <DataTable<Purchase>
      rows={rows}
      empty={label('لا توجد عمليات شراء', 'No purchases found')}
      footer={<InventoryPager page={page} total={total} onPage={onPage} />}
      columns={[
        {
          key: 'number',
          header: label('رقم الشراء', 'Purchase #'),
          cell: (p) => (
            <>
              <strong className="text-[#741F28]">
                <bdi>#PO-{p.number}</bdi>
              </strong>
              {p.status !== 'received' && (
                <small className="block">
                  {statusLabel(p.status, isArabic)}
                </small>
              )}
            </>
          ),
        },
        {
          key: 'vendor',
          header: label('المورد', 'Supplier'),
          cell: (p) => p.vendor_name,
        },
        {
          key: 'reference',
          header: label('رقم الفاتورة / المرجع', 'Invoice / reference'),
          cell: (p) => <bdi>{p.reference || '—'}</bdi>,
        },
        {
          key: 'date',
          header: label('تاريخ الشراء', 'Purchase date'),
          cell: (p) => date.format(new Date(p.purchase_date)),
        },
        {
          key: 'total',
          header: label('الإجمالي', 'Total'),
          cell: (p) => (
            <bdi>
              {displayMoney(
                p.total_minor,
                scope.organization.currency,
                language,
              )}
            </bdi>
          ),
        },
        {
          key: 'actions',
          header: label('الإجراءات', 'Actions'),
          cell: (p) => (
            <UIButton
              tone="secondary"
              size="xs"
              leadingIcon="eye"
              onClick={() => onDetails(p.id)}
            >
              {label('عرض التفاصيل', 'View Details')}
            </UIButton>
          ),
        },
      ]}
    />
  );
}

function MovementsSummary({
  rows,
  scope,
  netValue,
}: {
  rows: Movement[];
  scope: InventoryScope;
  netValue?: string | number;
}) {
  const { label, language } = useInventoryLabels();
  const countByKind = (kind: string) =>
    rows.filter((r) => r.kind === kind).length;
  const pageValue = rows.reduce(
    (sum, r) => sum + Number(r.value_change_minor || 0),
    0,
  );

  return (
    <section className="grid gap-4 lg:grid-cols-12">
      <SectionCard
        title={label(
          'ملخص الحركات (الصفحة الحالية)',
          'Movements Breakdown (Current Page)',
        )}
        icon="calendar"
        className="lg:col-span-8"
        bodyClassName="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
      >
        {(
          [
            ['opening', 'رصيد افتتاحي', 'Opening', 'inventoryOverview'],
            ['purchase_receipt', 'استلام مشتريات', 'Receipts', 'vendors'],
            ['purchase_return', 'مرتجع مورد', 'Returns', 'movements'],
            [
              'order_consumption',
              'استهلاك الطلبات',
              'Order Consumption',
              'orders',
            ],
            ['waste', 'هالك', 'Wastage', 'wastage'],
            ['adjustment', 'تسوية جرد', 'Adjustments', 'scale'],
          ] as const
        ).map(([kind, ar, en, icon]) => (
          <div
            key={kind}
            className="grid gap-1 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3 text-center"
          >
            <div className="inline-flex items-center justify-center gap-1.5 text-lg font-extrabold text-[#211613]">
              <AppIcon name={icon} size={15} className="text-[#741F28]" />
              <span>{countByKind(kind)}</span>
            </div>
            <span className="text-[11px] font-medium text-[#7A6E68]">
              {label(ar, en)}
            </span>
          </div>
        ))}
      </SectionCard>

      <StatCard
        icon="inventory"
        tone={Number(netValue ?? pageValue) >= 0 ? 'success' : 'danger'}
        label={label('صافي تغير قيمة المخزون', 'Net Inventory Value Change')}
        value={displayMoney(
          netValue ?? pageValue,
          scope.organization.currency,
          language,
        )}
        subtitle={
          netValue == null
            ? label('إجمالي قيمة الحركات بالصفحة', 'Current page only')
            : label('جميع الحركات المطابقة للفلاتر', 'All filtered movements')
        }
        className="lg:col-span-4"
      />
    </section>
  );
}

function InventoryReconciliation({ scope }: { scope: InventoryScope }) {
  const { label } = useInventoryLabels();
  const [checking, setChecking] = useState(false);
  const reconciliation = useInventoryRead<{
    rows: {
      item_id: string;
      name: string;
      balance_quantity: string;
      ledger_quantity: string;
    }[];
    has_more: boolean;
  }>(scope, 'reconciliation', 1, '', null, '', checking);

  return (
    <SectionCard
      title={label('مطابقة الأرصدة مع سجل الحركات', 'Balance Reconciliation')}
      subtitle={label(
        'التحقق من تطابق الأرصدة الحالية مع مجموع الحركات المسجلة في الدفتر',
        'Verify current stock balances match the immutable ledger',
      )}
      icon="shieldCheck"
      actions={
        <UIButton
          tone="secondary"
          size="sm"
          leadingIcon="refresh"
          onClick={() => {
            setChecking(true);
            if (checking) void reconciliation.refetch();
          }}
        >
          {label('فحص المطابقة الآن', 'Run Reconciliation Check')}
        </UIButton>
      }
    >
      {!checking ? (
        <p className="!m-0 text-xs text-[#7A6E68]">
          {label(
            'اضغط على "فحص المطابقة الآن" للتحقق من سلامة جميع الأرصدة.',
            'Click "Run Reconciliation Check" to verify all item balances.',
          )}
        </p>
      ) : reconciliation.isPending ? (
        <InventoryLoading />
      ) : reconciliation.isError ? (
        <InventoryError
          error={reconciliation.error}
          retry={() => reconciliation.refetch()}
        />
      ) : (
        <NoticeBanner
          tone={!reconciliation.data.rows.length ? 'success' : 'warning'}
          icon={
            !reconciliation.data.rows.length ? 'checkCircle' : 'alertTriangle'
          }
        >
          {!reconciliation.data.rows.length
            ? label(
                'كل الأرصدة والقيم مطابقة للحركات المسجلة.',
                'All balances and values match recorded movements.',
              )
            : label(
                'توجد فروق تحتاج مراجعة. لم يتم تغيير أي رصيد تلقائيًا.',
                'Discrepancies need review. No balances were changed automatically.',
              )}
          {reconciliation.data.rows.map((row) => (
            <p key={row.item_id} className="!mt-1 font-mono text-xs">
              {row.name}: {formatQuantity(row.balance_quantity)} /{' '}
              {formatQuantity(row.ledger_quantity)}
            </p>
          ))}
        </NoticeBanner>
      )}
    </SectionCard>
  );
}
