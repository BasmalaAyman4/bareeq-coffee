import { useMemo, useRef, useState } from 'react';
import { isStaffAccessDenied } from '@/features/auth/hooks/staff-session-policy';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import type { Product as MenuProduct } from '@/types/catalog';
import { UIButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchInput } from '@/components/ui/search-input';
import { Switch } from '@/components/ui/switch';
import { Dialog } from '@/components/ui/modal';
import { DataTable } from '@/components/ui/table';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { FilterBar, FilterPills } from '@/components/ui/filter-bar';
import { StatusBadge } from '@/components/ui/status-badge';
import { NoticeBanner } from '@/components/ui/feedback';
import { AppImage } from '@/components/ui/app-image';
import {
  useInventoryAccess,
  useInventoryRead,
  useInventoryCommand,
  useDebouncedSearch,
  useInventoryItemSelection,
} from '@/features/inventory/hooks';
import {
  exportCsv,
  InventoryError,
  InventoryLoading,
  InventoryPager,
  statusBadgeTone,
  useInventoryLabels,
} from '@/features/inventory/ui';
import {
  displayMoney,
  toMinor,
  formatQuantity,
  formatPercentage,
  compatibleCountUnits,
  unitLabel,
  shiftDecimal,
  fromMinor,
} from '@/features/inventory/format';
import { useMenu } from '@/features/catalog/hooks/use-menu';
import type {
  InventoryScope,
  InventoryItem,
  Page,
} from '@/features/inventory/types';

type Module = 'recipes' | 'counts' | 'expenses' | 'employees';
type Count = {
  id: string;
  status: string;
  created_at: string;
  notes: string;
  item_count: number;
  counted_count?: number;
  shortage_minor?: string;
  surplus_minor?: string;
  net_variance_minor?: string;
  missing_cost_count?: number;
  count_mode?: string;
  can_approve?: boolean;
  approved_at?: string | null;
  approved_by_name?: string | null;
};
type CountLine = {
  item_id: string;
  name: string;
  name_ar?: string;
  measured_at?: string | null;
  base_unit: string;
  expected: string | null;
  actual: string | null;
  variance: string | null;
  variance_minor?: string | null;
};
type Expense = {
  id: string;
  amount_minor: string;
  description: string;
  category: string;
  payment_method: string;
  expense_date: string;
  voided_at: string | null;
};
type Ingredient = {
  item_id: string;
  quantity: string;
  replaces_item_id?: string | null;
  name?: string;
  base_unit?: string;
};
type Recipe = {
  id: string;
  variant_id: string | null;
  modifier_id: string | null;
  fulfillment: string;
  version: number;
  tracked: boolean;
  ingredients: Ingredient[];
};
type Product = {
  id: string;
  name: string;
  variants: { id: string; name: string }[];
  modifiers: { id: string; name: string }[];
  recipes: Recipe[];
};
type Employee = {
  user_id: string;
  user_code: string | null;
  role: string;
  active: boolean;
  all_branches: boolean;
  full_name?: string;
  phone?: string;
  contact_email?: string;
};

function useRead<T>(
  scope: InventoryScope,
  view: string,
  page = 1,
  search = '',
  id: string | null = null,
  filter = '',
) {
  return useInventoryRead<T>(
    scope,
    view,
    page,
    search,
    id,
    filter,
    true,
    'management_read',
  );
}

export function ManagementWorkspace({
  userId,
  module,
}: {
  userId: string;
  module: Module;
}) {
  const access = useInventoryAccess(userId);
  const [org, setOrg] = useState('');
  const [branch, setBranch] = useState('');
  const { label } = useInventoryLabels();

  if (access.isPending) return <InventoryLoading />;
  if (access.error && (!access.data || isStaffAccessDenied(access.error)))
    return <InventoryError error={access.error} />;

  const organization =
    access.data?.find((o) => o.organization_id === org) || access.data?.[0];

  if (!organization) {
    return (
      <NoticeBanner tone="warning" icon="alertTriangle">
        {label(
          'لا توجد صلاحية متاحة لهذا الحساب.',
          'No access is available for this account.',
        )}
      </NoticeBanner>
    );
  }

  const branchObj =
    organization.branches.find((b) => b.id === branch) ||
    organization.branches[0];

  if (!branchObj) {
    return (
      <NoticeBanner tone="warning" icon="alertTriangle">
        {label('لا يوجد فرع متاح.', 'No branch available.')}
      </NoticeBanner>
    );
  }

  const scopeControls = (
    <div className="flex flex-wrap items-center gap-2">
      {access.data.length > 1 && (
        <Select
          aria-label={label('النشاط', 'Business')}
          leadingIcon="building"
          wrapperClassName="w-auto min-w-[12.5rem]"
          className="!h-10"
          value={organization.organization_id}
          onChange={(e) => {
            setOrg(e.target.value);
            setBranch('');
          }}
        >
          {access.data.map((o) => (
            <option key={o.organization_id} value={o.organization_id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
      <Select
        aria-label={label('الفرع', 'Branch')}
        leadingIcon="store"
        wrapperClassName="w-44"
        className="!h-10"
        value={branchObj.id}
        onChange={(e) => setBranch(e.target.value)}
      >
        {organization.branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </Select>
    </div>
  );

  return (
    <ManagementPanel
      key={organization.organization_id + branchObj.id + module}
      scope={{ organization, branchId: branchObj.id, userId }}
      branchName={branchObj.name}
      module={module}
      scopeControls={scopeControls}
    />
  );
}

function ManagementPanel({
  scope,
  branchName,
  module,
  scopeControls,
}: {
  scope: InventoryScope;
  branchName: string;
  module: Module;
  scopeControls: React.ReactNode;
}) {
  const { label, language } = useInventoryLabels();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [countFilter, setCountFilter] = useState('all');
  const [modal, setModal] = useState(false);
  const [countCreate, setCountCreate] = useState(false);
  const [selectedCountId, setSelectedCountId] = useState<string | null>(null);
  const countView = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const openCount = (id: string) => {
    listScroll.current = window.scrollY;
    setSelectedCountId(id);
    requestAnimationFrame(() =>
      countView.current?.scrollIntoView({ block: 'start' }),
    );
  };
  const closeCount = () => {
    setSelectedCountId(null);
    requestAnimationFrame(() => window.scrollTo({ top: listScroll.current }));
  };
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(
    null,
  );
  const [newEmployee, setNewEmployee] = useState(false);
  const [resetEmployee, setResetEmployee] = useState<Employee | null>(null);
  const [voidExpense, setVoidExpense] = useState<string | null>(null);

  const q = useRead<
    Page<Count | Expense | Product | Employee> & {
      summary?: {
        total_minor?: string;
        all?: number;
        pending?: number;
        in_progress?: number;
        approved?: number;
        next_scheduled_date?: string;
        scheduled_pending?: number;
      };
    }
  >(
    scope,
    module === 'recipes' ? 'catalog' : module,
    page,
    useDebouncedSearch(search),
    null,
    module === 'counts' ? countFilter : '',
  );
  const command = useInventoryCommand(scope, 'management_command');
  const changeCountFilter = (filter: string) => {
    setCountFilter(filter);
    setPage(1);
  };

  const createCount = () => setCountCreate(true);

  // Full-page Recipe Editor matching الوصفات.png
  if (module === 'recipes' && selectedProduct) {
    return (
      <RecipeEditorPage
        scope={scope}
        product={selectedProduct}
        onBack={() => setSelectedProduct(null)}
        onSaved={() => setSelectedProduct(null)}
      />
    );
  }

  const headerMeta: Record<
    Module,
    {
      title: string;
      subtitle: string;
      icon: Parameters<typeof PageHeader>[0]['icon'];
    }
  > = {
    recipes: {
      title: label('الوصفات', 'Recipes'),
      subtitle: label(
        'إدارة وصفات المنتجات ومكوناتها وتكاليفها وهوامش الربح',
        'Manage product recipes, ingredient consumption, costs, and profit margins',
      ),
      icon: 'recipes',
    },
    counts: {
      title: label('الجرد', 'Stock Count'),
      subtitle: label(
        'إدارة جلسات الجرد الشهرية واليدوية، ومراجعة الفروقات واعتمادها',
        'Manage scheduled and manual stock counts, review variances, and approve adjustments',
      ),
      icon: 'counts',
    },
    expenses: {
      title: label('المصروفات', 'Expenses'),
      subtitle: label(
        'تسجيل مصروفات التشغيل اليومية والشهرية بشكل منفصل عن تكلفة المخزون',
        'Record operating expenses separately from inventory purchase costs',
      ),
      icon: 'expenses',
    },
    employees: {
      title: label('الموظفون والصلاحيات', 'Employees & Permissions'),
      subtitle: label(
        'إدارة أعضاء الفريق وأدوارهم ونطاق الفروع المصرّح بها',
        'View organization staff members, roles, and branch access permissions',
      ),
      icon: 'employees',
    },
  };

  const meta = headerMeta[module];

  if (module === 'counts' && selectedCountId) {
    return (
      <div ref={countView} className="grid gap-4">
        <PageHeader
          icon="counts"
          title={'SC-' + selectedCountId.slice(0, 6).toUpperCase()}
          subtitle={branchName}
          actions={
            <UIButton size="sm" tone="secondary" onClick={closeCount}>
              {label('العودة إلى الجرد', 'Back to Stock Counts')}
            </UIButton>
          }
        />
        <CountDetailsSection
          key={selectedCountId}
          scope={scope}
          id={selectedCountId}
          onClose={closeCount}
          dedicated
        />
      </div>
    );
  }

  return (
    <section className="grid gap-5">
      <PageHeader
        icon={meta.icon}
        title={meta.title}
        subtitle={meta.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {scopeControls}
            {module === 'employees' && (
              <UIButton leadingIcon="plus" onClick={() => setNewEmployee(true)}>
                {label('إضافة كاشير', 'Add cashier')}
              </UIButton>
            )}
            {module === 'counts' && (
              <UIButton
                tone="primary"
                leadingIcon="plus"
                loading={command.isPending}
                onClick={createCount}
              >
                {label('بدء جرد جديد', 'Start Stock Count')}
              </UIButton>
            )}
            {module === 'expenses' && (
              <UIButton
                tone="primary"
                leadingIcon="plus"
                onClick={() => setModal(true)}
              >
                {label('تسجيل مصروف', 'Record Expense')}
              </UIButton>
            )}
          </div>
        }
      />

      {/* Module-specific KPI strips */}
      {module === 'counts' && q.data?.summary?.next_scheduled_date && (
        <NoticeBanner tone="info" icon="info">
          {label('الجرد الشهري القادم:', 'Next monthly stock count:')}{' '}
          {q.data.summary.next_scheduled_date} ·{' '}
          {label('جلسات شهرية معلقة:', 'Pending monthly sessions:')}{' '}
          {q.data.summary.scheduled_pending ?? 0}
        </NoticeBanner>
      )}
      <Dialog
        open={countCreate}
        title={label('بدء جرد المخزون', 'Start stock count')}
        onClose={() => setCountCreate(false)}
        closeOnBackdrop={false}
      >
        {countCreate && (
          <CountCreateForm
            scope={scope}
            branchName={branchName}
            done={(id) => {
              setCountCreate(false);
              openCount(id);
            }}
          />
        )}
      </Dialog>
      {module === 'counts' && q.data && (
        <CountsSummary
          summary={q.data.summary ?? {}}
          total={q.data.summary?.all ?? q.data.total}
          activeFilter={countFilter}
          onFilter={changeCountFilter}
        />
      )}

      {module === 'expenses' && q.data && (
        <ExpensesSummary
          rows={q.data.rows as Expense[]}
          totalMinor={q.data.summary?.total_minor ?? '0'}
          totalCount={q.data.total}
          currency={scope.organization.currency}
          language={language}
        />
      )}

      {module === 'recipes' && q.data && (
        <RecipesSummary rows={q.data.rows as Product[]} total={q.data.total} />
      )}

      {module === 'employees' && q.data && (
        <EmployeesSummary
          rows={q.data.rows as Employee[]}
          total={q.data.total}
        />
      )}

      <FilterBar
        pills={
          module === 'counts' ? (
            <FilterPills
              value={countFilter}
              onChange={changeCountFilter}
              options={[
                {
                  id: 'all',
                  label: label('الكل', 'All'),
                  count: q.data?.total,
                },
                {
                  id: 'draft',
                  label: countStatus('draft', label),
                  icon: 'fileText',
                },
                {
                  id: 'in_progress',
                  label: countStatus('in_progress', label),
                  icon: 'clock',
                },
                {
                  id: 'pending',
                  label: countStatus('pending', label),
                  icon: 'alertTriangle',
                },
                {
                  id: 'approved',
                  label: countStatus('approved', label),
                  icon: 'checkCircle',
                },
                { id: 'cancelled', label: label('ملغى', 'Cancelled') },
              ]}
            />
          ) : undefined
        }
      >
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
          placeholder={
            module === 'recipes'
              ? label('بحث باسم المنتج…', 'Search products…')
              : module === 'expenses'
                ? label(
                    'بحث بالوصف أو التصنيف…',
                    'Search by description or category…',
                  )
                : label('بحث…', 'Search…')
          }
        />
        <UIButton
          tone="secondary"
          leadingIcon="refresh"
          loading={q.isFetching}
          onClick={() => q.refetch()}
        >
          {label('تحديث', 'Refresh')}
        </UIButton>
      </FilterBar>

      <InventoryError error={q.error || command.error} />

      {q.isPending ? (
        <InventoryLoading />
      ) : (
        <>
          {module === 'counts' && (
            <div className="grid gap-5">
              <DataTable<Count>
                title={label('جلسات الجرد', 'Stock Count Sessions')}
                count={q.data?.total}
                rows={(q.data?.rows as Count[]) ?? []}
                empty={label(
                  'لا توجد جلسات جرد بعد.',
                  'No stock count sessions yet.',
                )}
                footer={
                  <InventoryPager
                    page={page}
                    total={q.data?.total || 0}
                    onPage={setPage}
                  />
                }
                mobileCard={(r) => (
                  <div className="grid gap-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="text-sm text-[#741F28]">
                          #SC-{r.id.slice(0, 6).toUpperCase()}
                        </strong>
                        <span className="block text-xs">
                          {r.count_mode === 'partial'
                            ? label('جرد جزئي', 'Partial count')
                            : label('جرد كامل', 'Full count')}
                        </span>
                        <p className="!mt-0.5 text-xs text-[#7A6E68]">
                          {branchName} · {r.item_count} {label('صنف', 'items')}
                        </p>
                      </div>
                      <StatusBadge tone={statusBadgeTone(r.status)} dot>
                        {countStatus(r.status, label)}
                      </StatusBadge>
                    </div>
                    <UIButton
                      size="xs"
                      tone="secondary"
                      leadingIcon="eye"
                      onClick={() => openCount(r.id)}
                    >
                      {countAction(r, label)}
                    </UIButton>
                  </div>
                )}
                columns={[
                  {
                    key: 'id',
                    header: label('رقم الجلسة', 'Session #'),
                    cell: (r) => (
                      <strong className="text-[#741F28]">
                        #SC-{r.id.slice(0, 6).toUpperCase()}
                        <small className="block">
                          {r.count_mode === 'partial'
                            ? label('جرد جزئي', 'Partial count')
                            : label('جرد كامل', 'Full count')}
                        </small>
                      </strong>
                    ),
                  },
                  {
                    key: 'branch',
                    header: label('الفرع', 'Branch'),
                    cell: () => branchName,
                  },
                  {
                    key: 'date',
                    header: label('تاريخ البدء', 'Started'),
                    cell: (r) => (
                      <span className="text-xs text-[#6D5F59]">
                        {new Intl.DateTimeFormat(language, {
                          numberingSystem: 'latn',
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }).format(new Date(r.created_at))}
                      </span>
                    ),
                  },
                  {
                    key: 'items',
                    header: label('الأصناف', 'Items'),
                    align: 'center',
                    cell: (r) => (
                      <strong>
                        {r.counted_count == null
                          ? r.item_count
                          : r.counted_count + ' / ' + r.item_count}
                      </strong>
                    ),
                  },
                  {
                    key: 'status',
                    header: label('الحالة', 'Status'),
                    cell: (r) => (
                      <StatusBadge tone={statusBadgeTone(r.status)} dot>
                        {countStatus(r.status, label)}
                      </StatusBadge>
                    ),
                  },
                  {
                    key: 'actions',
                    header: label('الإجراءات', 'Actions'),
                    align: 'end',
                    cell: (r) => (
                      <UIButton
                        size="xs"
                        tone="secondary"
                        leadingIcon="eye"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCount(r.id);
                        }}
                      >
                        {countAction(r, label)}
                      </UIButton>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {module === 'expenses' && (
            <DataTable<Expense>
              title={label('سجل المصروفات', 'Operating Expenses')}
              count={q.data?.total}
              rows={(q.data?.rows as Expense[]) ?? []}
              empty={label(
                'لا توجد مصروفات مسجلة بعد.',
                'No expenses recorded yet.',
              )}
              footer={
                <InventoryPager
                  page={page}
                  total={q.data?.total || 0}
                  onPage={setPage}
                />
              }
              columns={[
                {
                  key: 'desc',
                  header: label('الوصف', 'Description'),
                  cell: (r) => (
                    <div>
                      <strong className="block">{r.description}</strong>
                      <span className="text-xs text-[#8A7D77]">
                        {r.expense_date}
                      </span>
                    </div>
                  ),
                },
                {
                  key: 'category',
                  header: label('التصنيف', 'Category'),
                  cell: (r) => (
                    <StatusBadge tone="neutral">
                      {expenseCategoryLabel(r.category, label)}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'method',
                  header: label('طريقة الدفع', 'Method'),
                  cell: (r) => r.payment_method,
                },
                {
                  key: 'amount',
                  header: label('المبلغ', 'Amount'),
                  cell: (r) => (
                    <strong>
                      {displayMoney(
                        r.amount_minor,
                        scope.organization.currency,
                        language,
                      )}
                    </strong>
                  ),
                },
                {
                  key: 'status',
                  header: label('الحالة', 'Status'),
                  cell: (r) =>
                    r.voided_at ? (
                      <StatusBadge tone="danger" dot>
                        {label('ملغى', 'Voided')}
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="success" dot>
                        {label('مسجل', 'Recorded')}
                      </StatusBadge>
                    ),
                },
                {
                  key: 'action',
                  header: label('الإجراء', 'Action'),
                  align: 'end',
                  cell: (r) =>
                    !r.voided_at ? (
                      <UIButton
                        size="xs"
                        tone="secondary"
                        leadingIcon="xCircle"
                        onClick={() => setVoidExpense(r.id)}
                      >
                        {label('إلغاء مسجل', 'Void entry')}
                      </UIButton>
                    ) : null,
                },
              ]}
            />
          )}

          {module === 'recipes' && (
            <DataTable<Product>
              title={label('قائمة وصفات المنتجات', 'Product Recipes')}
              count={q.data?.total}
              rows={(q.data?.rows as Product[]) ?? []}
              empty={label('لا توجد منتجات نشطة.', 'No active products found.')}
              footer={
                <InventoryPager
                  page={page}
                  total={q.data?.total || 0}
                  onPage={setPage}
                />
              }
              columns={[
                {
                  key: 'product',
                  header: label('المنتج', 'Product'),
                  cell: (r) => (
                    <div className="flex items-center gap-3">
                      <AppImage fallbackIcon="coffee" size="sm" />
                      <div>
                        <strong className="block">{r.name}</strong>
                        <span className="text-xs text-[#8A7D77]">
                          {r.variants.length} {label('أحجام', 'variants')} ·{' '}
                          {r.modifiers.length} {label('إضافات', 'modifiers')}
                        </span>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: label('حالة الوصفة', 'Recipe Status'),
                  cell: (r) =>
                    r.recipes.length ? (
                      <StatusBadge tone="success" dot>
                        {label(
                          `وصفات محفوظة (${r.recipes.length})`,
                          `Saved recipes (${r.recipes.length})`,
                        )}
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="warning" dot>
                        {label('الوصفة غير مكتملة', 'Recipe missing')}
                      </StatusBadge>
                    ),
                },
                {
                  key: 'action',
                  header: label('الإجراء', 'Action'),
                  align: 'end',
                  cell: (r) => (
                    <UIButton
                      size="xs"
                      tone="primary"
                      leadingIcon="edit"
                      onClick={() => setSelectedProduct(r)}
                    >
                      {label('إدارة الوصفة', 'Manage Recipe')}
                    </UIButton>
                  ),
                },
              ]}
            />
          )}

          {module === 'employees' && (
            <DataTable<Employee>
              title={label('فريق العمل والصلاحيات', 'Staff & Permissions')}
              count={q.data?.total}
              getRowKey={(r) => r.user_id}
              rows={(q.data?.rows as Employee[]) ?? []}
              empty={label('لا يوجد موظفون مسجلون بعد.', 'No employees found.')}
              footer={
                <InventoryPager
                  page={page}
                  total={q.data?.total || 0}
                  onPage={setPage}
                />
              }
              columns={[
                {
                  key: 'user',
                  header: label('الموظف / الكود', 'Staff Member'),
                  cell: (r) => (
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#F7ECE9] text-xs font-bold text-[#741F28]">
                        {(r.user_code || r.user_id).slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <strong>
                          {r.full_name || r.user_code || r.user_id.slice(0, 8)}
                        </strong>
                        {r.full_name && (
                          <div className="text-xs text-[#7A6E68]">
                            {r.user_code}
                          </div>
                        )}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'role',
                  header: label('الدور', 'Role'),
                  cell: (r) => <StatusBadge tone="brand">{r.role}</StatusBadge>,
                },
                {
                  key: 'branches',
                  header: label('نطاق الفروع', 'Branch Access'),
                  cell: (r) => (
                    <StatusBadge tone="neutral">
                      {r.all_branches
                        ? label('كل الفروع', 'All branches')
                        : label('فروع محددة', 'Assigned branches')}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'status',
                  header: label('الحالة', 'Status'),
                  cell: (r) => (
                    <StatusBadge dot tone={r.active ? 'success' : 'danger'}>
                      {r.active
                        ? label('نشط', 'Active')
                        : label('موقوف', 'Inactive')}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'access',
                  header: label('الصلاحيات', 'Access'),
                  cell: (r) =>
                    r.role === 'owner' ? null : (
                      <div className="flex flex-wrap gap-1">
                        <UIButton
                          size="xs"
                          tone="secondary"
                          onClick={() => setSelectedEmployee(r)}
                        >
                          {label('تعديل الوصول', 'Manage access')}
                        </UIButton>
                        {r.role === 'cashier' && (
                          <UIButton
                            size="xs"
                            tone="secondary"
                            onClick={() => setResetEmployee(r)}
                          >
                            {label('إعادة تعيين كلمة المرور', 'Reset password')}
                          </UIButton>
                        )}
                      </div>
                    ),
                },
              ]}
            />
          )}
        </>
      )}

      <Dialog
        open={modal}
        closeOnBackdrop={false}
        title={label('تسجيل مصروف تشغيلي', 'Record Operating Expense')}
        onClose={() => setModal(false)}
      >
        {modal && (
          <ExpenseForm
            scope={scope}
            onCancel={() => setModal(false)}
            done={() => setModal(false)}
          />
        )}
      </Dialog>
      <Dialog
        open={!!selectedEmployee}
        title={label('وصول الموظف', 'Employee branch access')}
        onClose={() => setSelectedEmployee(null)}
      >
        {selectedEmployee && (
          <EmployeeAccessForm
            scope={scope}
            employee={selectedEmployee}
            onDone={() => {
              setSelectedEmployee(null);
              void q.refetch();
            }}
          />
        )}
      </Dialog>
      <Dialog
        open={newEmployee}
        title={label('إضافة كاشير', 'Add cashier')}
        onClose={() => setNewEmployee(false)}
      >
        {newEmployee && (
          <EmployeeProvisionForm
            scope={scope}
            onDone={() => {
              setNewEmployee(false);
              void q.refetch();
            }}
          />
        )}
      </Dialog>
      <Dialog
        open={!!resetEmployee}
        title={label('إعادة تعيين كلمة المرور', 'Reset employee password')}
        onClose={() => setResetEmployee(null)}
      >
        {resetEmployee && (
          <EmployeeProvisionForm
            scope={scope}
            employee={resetEmployee}
            onDone={() => {
              setResetEmployee(null);
              void q.refetch();
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={!!voidExpense}
        closeOnBackdrop={false}
        title={label(
          'إلغاء المصروف مع حفظ سجله',
          'Void expense, retain history',
        )}
        onClose={() => setVoidExpense(null)}
      >
        {voidExpense && (
          <VoidExpense
            scope={scope}
            id={voidExpense}
            onCancel={() => setVoidExpense(null)}
            done={() => setVoidExpense(null)}
          />
        )}
      </Dialog>
    </section>
  );
}

type EmployeeAccess = {
  active: boolean;
  all_branches: boolean;
  version: number;
  branch_ids: string[];
};

function EmployeeProvisionForm({
  scope,
  employee,
  onDone,
}: {
  scope: InventoryScope;
  employee?: Employee;
  onDone: () => void;
}) {
  const { label } = useInventoryLabels();
  const [allBranches, setAllBranches] = useState(false);
  const [branchIds, setBranchIds] = useState([scope.branchId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = new FormData(e.currentTarget),
          password = String(form.get('password') ?? '');
        if (password !== form.get('confirm')) {
          setError(
            new Error(
              label('كلمتا المرور غير متطابقتين', 'Passwords do not match'),
            ),
          );
          return;
        }
        setBusy(true);
        setError(null);
        try {
          if (employee)
            await api('employee_reset', {
              organization_id: scope.organization.organization_id,
              user_id: employee.user_id,
              password,
            });
          else
            await api('employee_create', {
              organization_id: scope.organization.organization_id,
              code: form.get('code'),
              full_name: form.get('name'),
              phone: form.get('phone'),
              contact_email: form.get('email'),
              password,
              all_branches: allBranches,
              branch_ids: allBranches ? [] : branchIds,
            });
          onDone();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      {employee ? (
        <strong>{employee.full_name || employee.user_code}</strong>
      ) : (
        <>
          <Field label={label('الاسم الكامل', 'Full name')} required>
            <TextInput name="name" required maxLength={120} />
          </Field>
          <Field label={label('كود الموظف', 'Employee code')} required>
            <TextInput
              name="code"
              inputMode="numeric"
              pattern="[0-9]{2,12}"
              required
              maxLength={12}
            />
          </Field>
          <Field label={label('الهاتف', 'Phone')}>
            <TextInput name="phone" type="tel" maxLength={50} />
          </Field>
          <Field label={label('البريد للتواصل', 'Contact email')}>
            <TextInput name="email" type="email" maxLength={254} />
          </Field>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={allBranches}
              onChange={(e) => setAllBranches(e.target.checked)}
            />
            {label('كل الفروع', 'All branches')}
          </label>
          {!allBranches && (
            <fieldset className="grid gap-2">
              {scope.organization.branches.map((b) => (
                <label key={b.id} className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={branchIds.includes(b.id)}
                    onChange={(e) =>
                      setBranchIds((old) =>
                        e.target.checked
                          ? [...old, b.id]
                          : old.filter((id) => id !== b.id),
                      )
                    }
                  />
                  {b.name}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      <Field label={label('كلمة المرور', 'Password')} required>
        <TextInput
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
      </Field>
      <Field label={label('تأكيد كلمة المرور', 'Confirm password')} required>
        <TextInput
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
      </Field>
      <InventoryError error={error} />
      <UIButton
        type="submit"
        loading={busy}
        disabled={busy || (!employee && !allBranches && !branchIds.length)}
      >
        {employee
          ? label('إعادة تعيين', 'Reset password')
          : label('إنشاء حساب', 'Create account')}
      </UIButton>
    </form>
  );
}

function EmployeeAccessForm({
  scope,
  employee,
  onDone,
}: {
  scope: InventoryScope;
  employee: Employee;
  onDone: () => void;
}) {
  const query = useQuery({
    queryKey: [
      'organization',
      scope.userId,
      scope.organization.organization_id,
      'employee-access',
      employee.user_id,
    ],
    retry: false,
    queryFn: async () => {
      const result = await supabase.rpc('employee_access_read', {
        p_org: scope.organization.organization_id,
        p_member: employee.user_id,
      });
      if (result.error) throw result.error;
      return result.data as EmployeeAccess;
    },
  });
  if (query.isPending) return <InventoryLoading />;
  if (query.isError)
    return <InventoryError error={query.error} retry={() => query.refetch()} />;
  return (
    <EmployeeAccessEditor
      scope={scope}
      employee={employee}
      initial={query.data}
      onDone={onDone}
      key={query.data.version}
    />
  );
}

function EmployeeAccessEditor({
  scope,
  employee,
  initial,
  onDone,
}: {
  scope: InventoryScope;
  employee: Employee;
  initial: EmployeeAccess;
  onDone: () => void;
}) {
  const { label } = useInventoryLabels();
  const client = useQueryClient();
  const [active, setActive] = useState(initial.active);
  const [allBranches, setAllBranches] = useState(initial.all_branches);
  const [branchIds, setBranchIds] = useState(
    initial.branch_ids.filter((id) =>
      scope.organization.branches.some((b) => b.id === id),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (active && !allBranches && !branchIds.length) return;
        setBusy(true);
        setError(null);
        try {
          const result = await supabase.rpc('employee_access_save', {
            p_org: scope.organization.organization_id,
            p_member: employee.user_id,
            p_version: initial.version,
            p_active: active,
            p_all: allBranches,
            p_branches: allBranches ? [] : branchIds,
          });
          if (result.error) throw result.error;
          await client.invalidateQueries({
            queryKey: [
              'organization',
              scope.userId,
              scope.organization.organization_id,
              'employee-access',
              employee.user_id,
            ],
          });
          onDone();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <strong>{employee.user_code ?? employee.user_id.slice(0, 8)}</strong>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          disabled={busy}
        />
        {label('الحساب نشط', 'Account active')}
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={allBranches}
          onChange={(e) => setAllBranches(e.target.checked)}
          disabled={busy}
        />
        {label('كل الفروع', 'All branches')}
      </label>
      {!allBranches && (
        <fieldset className="grid gap-2" disabled={busy}>
          <legend>{label('الفروع المسموح بها', 'Authorized branches')}</legend>
          {scope.organization.branches.map((b) => (
            <label key={b.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={branchIds.includes(b.id)}
                onChange={(e) =>
                  setBranchIds((old) =>
                    e.target.checked
                      ? [...old, b.id]
                      : old.filter((id) => id !== b.id),
                  )
                }
              />
              {b.name}
            </label>
          ))}
        </fieldset>
      )}
      {!active && (
        <NoticeBanner tone="warning" icon="alertTriangle">
          {label(
            'سيتم إيقاف وصول الموظف وإنهاء جلساته.',
            'Employee access will be disabled and their sessions revoked.',
          )}
        </NoticeBanner>
      )}
      <InventoryError error={error} />
      <UIButton
        type="submit"
        loading={busy}
        disabled={busy || (active && !allBranches && !branchIds.length)}
      >
        {label('حفظ الصلاحيات', 'Save access')}
      </UIButton>
    </form>
  );
}

function countAction(row: Count, label: (ar: string, en: string) => string) {
  if (row.status === 'draft' || row.status === 'in_progress')
    return label('متابعة الجرد', 'Continue Count');
  if (row.status === 'pending') return label('مراجعة الجرد', 'Review Count');
  return label('عرض التفاصيل', 'View Details');
}

function CountsSummary({
  summary,
  total,
  activeFilter,
  onFilter,
}: {
  summary: { pending?: number; in_progress?: number; approved?: number };
  total: number;
  activeFilter: string;
  onFilter: (f: string) => void;
}) {
  const { label } = useInventoryLabels();
  const pending = summary.pending ?? 0;
  const inProgress = summary.in_progress ?? 0;
  const approved = summary.approved ?? 0;

  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard
        icon="counts"
        label={label('إجمالي الجلسات', 'Total Sessions')}
        value={total}
        active={activeFilter === 'all'}
        onClick={() => onFilter('all')}
      />
      <StatCard
        tone="warning"
        icon="clock"
        label={label('بانتظار الاعتماد', 'Pending Approval')}
        value={pending}
        active={activeFilter === 'pending'}
        onClick={() => onFilter('pending')}
      />
      <StatCard
        icon="edit"
        label={label('قيد التنفيذ / مسودة', 'In Progress / Draft')}
        value={inProgress}
        active={activeFilter === 'in_progress'}
        onClick={() => onFilter('in_progress')}
      />
      <StatCard
        tone="success"
        icon="checkCircle"
        label={label('معتمدة', 'Approved')}
        value={approved}
        active={activeFilter === 'approved'}
        onClick={() => onFilter('approved')}
      />
    </section>
  );
}

function ExpensesSummary({
  rows,
  totalMinor,
  totalCount,
  currency,
  language,
}: {
  rows: Expense[];
  totalMinor: string;
  totalCount: number;
  currency: string;
  language: string;
}) {
  const { label } = useInventoryLabels();
  const voided = rows.filter((r) => !!r.voided_at).length;

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatCard
        tone="brand"
        icon="coins"
        label={label('إجمالي المصروفات النشطة', 'Total Active Expenses')}
        value={displayMoney(totalMinor, currency, language)}
      />
      <StatCard
        icon="expenses"
        label={label('عدد السجلات', 'Total Entries')}
        value={totalCount}
      />
      <StatCard
        tone="danger"
        icon="xCircle"
        label={label('سجلات ملغاة (الصفحة)', 'Voided (Page)')}
        value={voided}
      />
    </section>
  );
}

function RecipesSummary({ rows, total }: { rows: Product[]; total: number }) {
  const { label } = useInventoryLabels();
  const withRecipes = rows.filter((r) => r.recipes.length > 0).length;
  const missing = rows.filter((r) => r.recipes.length === 0).length;

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatCard
        icon="recipes"
        label={label('إجمالي المنتجات النشطة', 'Active Products')}
        value={total}
      />
      <StatCard
        tone="success"
        icon="checkCircle"
        label={label('لها وصفات محفوظة (الصفحة)', 'With Saved Recipes (Page)')}
        value={withRecipes}
      />
      <StatCard
        tone="warning"
        icon="alertTriangle"
        label={label('بدون وصفة (الصفحة)', 'Missing Recipe (Page)')}
        value={missing}
      />
    </section>
  );
}

function EmployeesSummary({
  rows,
  total,
}: {
  rows: Employee[];
  total: number;
}) {
  const { label } = useInventoryLabels();
  const active = rows.filter((r) => r.active).length;
  const allBranches = rows.filter((r) => r.all_branches).length;

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatCard
        icon="employees"
        label={label('إجمالي الأعضاء', 'Total Members')}
        value={total}
      />
      <StatCard
        tone="success"
        icon="checkCircle"
        label={label('نشطون (الصفحة)', 'Active (Page)')}
        value={active}
      />
      <StatCard
        icon="store"
        label={label('صلاحية كل الفروع', 'All Branches Access')}
        value={allBranches}
      />
    </section>
  );
}

function countStatus(
  status: string,
  label: (ar: string, en: string) => string,
) {
  const names: Record<string, [string, string]> = {
    draft: ['مسودة', 'Draft'],
    in_progress: ['قيد التنفيذ', 'In progress'],
    pending: ['بانتظار الاعتماد', 'Pending approval'],
    approved: ['معتمد', 'Approved'],
    cancelled: ['ملغى', 'Cancelled'],
  };
  return names[status] ? label(...names[status]) : status;
}

function expenseCategoryLabel(
  cat: string,
  label: (ar: string, en: string) => string,
) {
  const map: Record<string, [string, string]> = {
    rent: ['الإيجار', 'Rent'],
    salaries: ['الرواتب', 'Salaries'],
    electricity: ['الكهرباء', 'Electricity'],
    water: ['المياه', 'Water'],
    internet: ['الإنترنت', 'Internet'],
    maintenance: ['الصيانة', 'Maintenance'],
    marketing: ['التسويق', 'Marketing'],
    transport: ['النقل', 'Transport'],
    other: ['أخرى', 'Other'],
  };
  return map[cat] ? label(...map[cat]) : cat;
}

function ExpenseForm({
  scope,
  onCancel,
  done,
}: {
  scope: InventoryScope;
  onCancel: () => void;
  done: () => void;
}) {
  const { label } = useInventoryLabels();
  const command = useInventoryCommand(scope, 'management_command');
  const [error, setError] = useState<unknown>(null);

  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try {
          await command.execute('expense.create', {
            branch_id: scope.branchId,
            amount_minor: toMinor(
              String(f.get('amount')),
              scope.organization.currency,
            ),
            category: f.get('category'),
            payment_method: f.get('method'),
            expense_date: f.get('date'),
            description: f.get('description'),
          });
          done();
        } catch (err) {
          setError(err);
        }
      }}
    >
      <NoticeBanner tone="info" icon="info">
        {label(
          'مصروفات التشغيل فقط؛ لا تسجلي قيمة شراء المخزون هنا مرة أخرى.',
          'Operating expenses only. Do not record inventory purchases here again.',
        )}
      </NoticeBanner>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={label('المبلغ', 'Amount')} required>
          <TextInput
            name="amount"
            type="number"
            numeric={{ kind: 'money', currency: scope.organization.currency }}
            suffix={scope.organization.currency}
            required
          />
        </Field>
        <Field label={label('التاريخ', 'Date')} required>
          <TextInput name="date" type="date" required />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={label('التصنيف', 'Category')} required>
          <Select name="category">
            {[
              ['rent', 'الإيجار', 'Rent'],
              ['salaries', 'الرواتب', 'Salaries'],
              ['electricity', 'الكهرباء', 'Electricity'],
              ['water', 'المياه', 'Water'],
              ['internet', 'الإنترنت', 'Internet'],
              ['maintenance', 'الصيانة', 'Maintenance'],
              ['marketing', 'التسويق', 'Marketing'],
              ['transport', 'النقل', 'Transport'],
              ['other', 'أخرى', 'Other'],
            ].map(([val, ar, en]) => (
              <option key={val} value={val}>
                {label(ar, en)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={label('طريقة الدفع', 'Payment Method')} required>
          <Select name="method">
            {[
              ['cash', 'نقدي', 'Cash'],
              ['card', 'بطاقة', 'Card'],
              ['bank', 'تحويل بنكي', 'Bank'],
              ['instapay', 'إنستاباي', 'InstaPay'],
            ].map(([val, ar, en]) => (
              <option key={val} value={val}>
                {label(ar, en)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label={label('الوصف', 'Description')} required>
        <TextInput name="description" required maxLength={500} />
      </Field>

      <InventoryError error={error} />
      <div className="flex justify-end gap-2">
        <UIButton tone="secondary" onClick={onCancel}>
          {label('إلغاء', 'Cancel')}
        </UIButton>
        <UIButton type="submit" tone="primary" loading={command.isPending}>
          {label('حفظ المصروف', 'Save Expense')}
        </UIButton>
      </div>
    </form>
  );
}

function VoidExpense({
  scope,
  id,
  onCancel,
  done,
}: {
  scope: InventoryScope;
  id: string;
  onCancel: () => void;
  done: () => void;
}) {
  const { label } = useInventoryLabels();
  const command = useInventoryCommand(scope, 'management_command');
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try {
          if (
            await command.execute('expense.void', {
              id,
              reason: f.get('reason'),
            })
          )
            done();
        } catch {
          /* Shown via command.error */
        }
      }}
    >
      <Field label={label('سبب الإلغاء', 'Void Reason')} required>
        <TextInput name="reason" minLength={3} maxLength={500} required />
      </Field>
      <InventoryError error={command.error} />
      <div className="flex justify-end gap-2">
        <UIButton tone="secondary" onClick={onCancel}>
          {label('إلغاء', 'Cancel')}
        </UIButton>
        <UIButton type="submit" tone="danger" loading={command.isPending}>
          {label('تأكيد الإلغاء', 'Confirm Void')}
        </UIButton>
      </div>
    </form>
  );
}

function CountCreateForm({
  scope,
  done,
  branchName,
}: {
  scope: InventoryScope;
  done: (id: string) => void;
  branchName: string;
}) {
  const { label, language } = useInventoryLabels();
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState('full');
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const command = useInventoryCommand(scope, 'management_command');
  const items = useInventoryItemSelection(scope, mode === 'partial', true);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const result = (await command.executeResult('count.create', {
            branch_id: scope.branchId,
            notes: notes.trim(),
            mode,
            ...(mode === 'partial' ? { item_ids: selected } : {}),
          })) as { id: string } | false;
          if (result) done(result.id);
        } catch {
          /* command error shown below */
        }
      }}
    >
      <p className="text-sm">
        {label('الفرع', 'Branch')}: {branchName}
      </p>
      <Field label={label('ملاحظات (اختياري)', 'Notes (optional)')}>
        <TextInput
          value={notes}
          maxLength={500}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <Select
        aria-label={label('نوع الجرد', 'Count type')}
        value={mode}
        onChange={(e) => setMode(e.target.value)}
      >
        <option value="full">{label('جرد كامل', 'Full Stock Count')}</option>
        <option value="partial">
          {label('جرد جزئي', 'Partial Stock Count')}
        </option>
      </Select>
      {mode === 'partial' && (
        <>
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span>
            {selected.length} {label('صنف محدد', 'items selected')}
          </span>
          {items.isPending && <InventoryLoading />}
          <InventoryError error={items.error} />
          <div className="max-h-64 overflow-y-auto grid gap-2">
            {items.data
              ?.filter((i) =>
                `${i.name} ${i.name_ar} ${i.sku}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((i) => (
                <label className="flex gap-2 items-center" key={i.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(i.id)}
                    onChange={(e) =>
                      setSelected((old) =>
                        e.target.checked
                          ? [...old, i.id]
                          : old.filter((id) => id !== i.id),
                      )
                    }
                  />
                  {language === 'ar' && i.name_ar ? i.name_ar : i.name}
                </label>
              ))}
          </div>
        </>
      )}
      <InventoryError error={command.error} />
      <UIButton
        type="submit"
        loading={command.isPending}
        disabled={
          mode === 'partial' &&
          (!selected.length || items.isPending || !!items.error)
        }
      >
        {label('إنشاء الجلسة', 'Create session')}
      </UIButton>
    </form>
  );
}

function CountMeasurement({
  line,
  busy,
  onSave,
  onDirty,
}: {
  line: CountLine;
  busy: boolean;
  onSave: (quantity: string) => Promise<boolean>;
  onDirty: (dirty: boolean) => void;
}) {
  const { label, language } = useInventoryLabels();
  const [unit, setUnit] = useState(
    compatibleCountUnits(line.base_unit).find(
      (value) => value !== line.base_unit,
    ) ?? line.base_unit,
  );
  const [quantity, setQuantity] = useState(() =>
    line.actual == null
      ? ''
      : shiftDecimal(line.actual, unit === line.base_unit ? 0 : -3),
  );
  const [error, setError] = useState<unknown>(null);
  return (
    <form
      className="inline-flex max-w-full flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          if (
            await onSave(
              shiftDecimal(quantity, unit === line.base_unit ? 0 : 3),
            )
          )
            onDirty(false);
        } catch (error) {
          setError(error);
        }
      }}
    >
      <TextInput
        type="number"
        numeric={{ kind: 'quantity', unit, allowZero: true }}
        value={quantity}
        onChange={(e) => {
          setQuantity(e.target.value);
          onDirty(true);
        }}
        required
        aria-label={label('الكمية الفعلية', 'Actual counted quantity')}
        className="!h-9 !w-20"
      />
      <Select
        wrapperClassName="!w-24"
        className="!h-9"
        value={unit}
        aria-label={label('الوحدة', 'Unit')}
        onChange={(e) => {
          const next = e.target.value;
          if (quantity) {
            try {
              setQuantity(
                shiftDecimal(quantity, next === line.base_unit ? 3 : -3),
              );
            } catch {
              setQuantity('');
              onDirty(true);
            }
          }
          setUnit(next);
        }}
      >
        {compatibleCountUnits(line.base_unit).map((u) => (
          <option key={u} value={u}>
            {unitLabel(u, language === 'ar')}
          </option>
        ))}
      </Select>
      <UIButton type="submit" size="xs" tone="secondary" loading={busy}>
        {label('حفظ', 'Save')}
      </UIButton>
      <InventoryError error={error} />
    </form>
  );
}

export function CountDetailsSection({
  scope,
  id,
  onClose,
  dedicated = false,
}: {
  scope: InventoryScope;
  id: string;
  onClose: () => void;
  dedicated?: boolean;
}) {
  const { label, language } = useInventoryLabels();
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const [reviewing, setReviewing] = useState(false);
  const [confirmApproval, setConfirmApproval] = useState(false);
  const [dirty, setDirty] = useState<string[]>([]);
  const q = useRead<Page<CountLine> & { summary: Count }>(
    scope,
    'count',
    page,
    '',
    id,
  );
  const command = useInventoryCommand(scope, 'management_command');
  const act = async (action: string) => {
    try {
      if (await command.execute(action, { id })) setConfirmApproval(false);
    } catch {
      /* Shown via command.error */
    }
  };

  if (q.isPending) return <InventoryLoading />;
  if (q.error) return <InventoryError error={q.error} />;

  const summary = q.data!.summary;
  const rows = q.data?.rows ?? [];
  const editable = ['draft', 'in_progress'].includes(summary.status || '');
  const showResults = !dedicated || reviewing || !editable;
  const allSaved =
    !!summary.item_count &&
    summary.counted_count === summary.item_count &&
    dirty.length === 0;
  const exportCount = async () => {
    if (exporting || summary.status !== 'approved') return;
    setExporting(true);
    setExportError(null);
    try {
      const all: CountLine[] = [];
      for (let exportPage = 1; ; exportPage++) {
        const { data, error } = await supabase.rpc('management_read', {
          p_org: scope.organization.organization_id,
          p_branch: scope.branchId,
          p_view: 'count',
          p_page: exportPage,
          p_id: id,
        });
        if (error) throw error;
        const result = data as Page<CountLine> & { summary: Count };
        if (result.summary.status !== 'approved')
          throw new Error('Count is not approved');
        all.push(...result.rows);
        if (all.length >= result.total) break;
        if (!result.rows.length)
          throw new Error('Incomplete stock count export');
      }
      exportCsv(
        `stock-count-${id.slice(0, 8)}.csv`,
        [
          'Item',
          'Unit',
          'Expected',
          'Actual',
          'Variance',
          `Variance (${scope.organization.currency})`,
          'Measured at',
          'Session reference',
        ],
        all.map((r) => [
          language === 'ar' && r.name_ar ? r.name_ar : r.name,
          unitLabel(r.base_unit, language === 'ar'),
          r.expected ?? '',
          r.actual ?? '',
          r.variance ?? '',
          r.variance_minor == null
            ? ''
            : fromMinor(r.variance_minor, scope.organization.currency),
          r.measured_at ?? '',
          `SC-${id.slice(0, 6).toUpperCase()}`,
        ]),
      );
    } catch (error) {
      setExportError(error);
    } finally {
      setExporting(false);
    }
  };

  return (
    <SectionCard
      title={
        dedicated
          ? summary.status === 'approved' || summary.status === 'cancelled'
            ? label('نتائج الجرد', 'Stock Count Results')
            : showResults
              ? label('مراجعة الجرد', 'Review Stock Count')
              : label('تسجيل الكميات', 'Enter Counted Quantities')
          : 'SC-' + id.slice(0, 6).toUpperCase()
      }
      icon="counts"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={statusBadgeTone(summary.status)} dot>
            {countStatus(summary.status, label)}
          </StatusBadge>
          {summary.status === 'approved' && (
            <UIButton
              size="xs"
              tone="secondary"
              leadingIcon="download"
              loading={exporting}
              onClick={exportCount}
            >
              {label('تصدير CSV', 'Export CSV')}
            </UIButton>
          )}
          {!dedicated && (
            <UIButton
              size="icon"
              tone="quiet"
              leadingIcon="x"
              onClick={onClose}
              aria-label={label('إغلاق', 'Close')}
            />
          )}
        </div>
      }
      bodyClassName="grid gap-4"
    >
      <InventoryError error={exportError} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span>
          {summary.count_mode === 'partial'
            ? label('جرد جزئي', 'Partial Stock Count')
            : label('جرد كامل', 'Full Stock Count')}
        </span>
        <time dateTime={summary.created_at}>
          {new Intl.DateTimeFormat(language, {
            numberingSystem: 'latn',
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: scope.organization.timezone,
          }).format(new Date(summary.created_at))}
        </time>
        {summary.notes && <span>{summary.notes}</span>}
        {summary.approved_at && (
          <span>
            {label('تاريخ الاعتماد', 'Approved')}:{' '}
            <time dateTime={summary.approved_at}>
              {new Intl.DateTimeFormat(language, {
                numberingSystem: 'latn',
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: scope.organization.timezone,
              }).format(new Date(summary.approved_at))}
            </time>
            {summary.approved_by_name ? ' · ' + summary.approved_by_name : ''}
          </span>
        )}
      </div>
      <div className="grid gap-2">
        <strong>
          {summary.counted_count ?? 0} {label('من', 'of')} {summary.item_count}{' '}
          {label('أصناف محفوظة', 'items counted and saved')}
        </strong>
        {editable && (
          <small>
            {Math.max(0, summary.item_count - (summary.counted_count ?? 0))}{' '}
            {label('صنف متبقٍ', 'remaining')}
          </small>
        )}
        <progress
          aria-label={label('تقدّم الجرد', 'Counting progress')}
          className="h-2 w-full appearance-none overflow-hidden rounded-full bg-[#EFE8E1] [&::-moz-progress-bar]:bg-[#741F28] [&::-webkit-progress-bar]:bg-[#EFE8E1] [&::-webkit-progress-value]:bg-[#741F28]"
          value={summary.counted_count ?? 0}
          max={summary.item_count || 1}
        />
        <div
          hidden={!showResults}
          className={showResults ? 'grid grid-cols-1 gap-2 sm:grid-cols-3' : ''}
        >
          {[
            [label('قيمة العجز', 'Shortage'), summary.shortage_minor],
            [label('قيمة الزيادة', 'Surplus'), summary.surplus_minor],
            [label('صافي الفرق', 'Net variance'), summary.net_variance_minor],
          ].map(([title, value]) => (
            <div key={title} className="rounded-lg border p-3">
              <div>{title}</div>
              <strong>
                {value == null
                  ? '—'
                  : displayMoney(value, scope.organization.currency, language)}
              </strong>
            </div>
          ))}
        </div>
        {!!summary.missing_cost_count && (
          <NoticeBanner tone="warning" icon="info">
            {label(
              'بعض القيم غير مسجلة تاريخياً',
              'Some historical costs are not recorded',
            )}
          </NoticeBanner>
        )}
      </div>
      {editable && !reviewing && (
        <NoticeBanner tone="info" icon="info">
          {label(
            'قيسي كل صنف ثم احفظي قياسه فورًا. أي حركة بعد الحفظ تظل محفوظة عند اعتماد فرق الجرد.',
            'Measure each item and save immediately. Subsequent movements are preserved when variances are approved.',
          )}
        </NoticeBanner>
      )}

      <DataTable<CountLine>
        rows={rows}
        getRowKey={(r) => r.item_id}
        footer={
          <InventoryPager
            page={page}
            total={q.data?.total || 0}
            onPage={(next) => {
              if (!dirty.length) setPage(next);
            }}
          />
        }
        columns={(
          [
            {
              key: 'idx',
              header: '#',
              cell: (_, idx) => (page - 1) * 20 + idx + 1,
            },
            {
              key: 'item',
              header: label('الصنف', 'Item'),
              cell: (r) => (
                <strong>
                  {language === 'ar' && r.name_ar ? r.name_ar : r.name}
                </strong>
              ),
            },
            {
              key: 'unit',
              header: label('الوحدة', 'Unit'),
              cell: (r) => unitLabel(r.base_unit, language === 'ar'),
            },
            {
              key: 'expected',
              header: label('الكمية المتوقعة', 'Expected'),
              cell: (r) => formatQuantity(r.expected, language),
            },
            {
              key: 'actual',
              header: label('الكمية الفعلية', 'Actual Qty'),
              cell: (r) =>
                editable && !reviewing ? (
                  <CountMeasurement
                    key={r.item_id + String(r.measured_at)}
                    line={r}
                    busy={command.isPending}
                    onSave={(quantity) =>
                      command.execute('count.measure', {
                        id,
                        item_id: r.item_id,
                        quantity,
                      })
                    }
                    onDirty={(value) =>
                      setDirty((old) =>
                        value
                          ? [...new Set([...old, r.item_id])]
                          : old.filter((x) => x !== r.item_id),
                      )
                    }
                  />
                ) : (
                  <strong>{formatQuantity(r.actual, language)}</strong>
                ),
            },
            {
              key: 'saved',
              header: label('حالة الحفظ', 'Saved status'),
              cell: (r) =>
                dirty.includes(r.item_id) ? (
                  label('تغييرات غير محفوظة', 'Unsaved changes')
                ) : r.measured_at ? (
                  <span>
                    {label('تم الحفظ', 'Saved')}
                    <br />
                    <small>
                      {new Intl.DateTimeFormat(language, {
                        numberingSystem: 'latn',
                        timeZone: scope.organization.timezone,
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(new Date(r.measured_at))}
                    </small>
                  </span>
                ) : (
                  label('غير محفوظ', 'Not saved')
                ),
            },
            {
              key: 'variance',
              header: label('الفرق', 'Variance'),
              cell: (r) => {
                const v = Number(r.variance);
                if (r.variance === null || r.variance === undefined) return '—';
                return (
                  <strong
                    className={
                      v > 0
                        ? 'text-[#1B6E3E]'
                        : v < 0
                          ? 'text-[#B42318]'
                          : 'text-[#6D5F59]'
                    }
                  >
                    <bdi>
                      {v > 0
                        ? `+${formatQuantity(r.variance, language)}`
                        : formatQuantity(r.variance, language)}
                    </bdi>
                  </strong>
                );
              },
            },
            {
              key: 'variance_val',
              header: label('قيمة الفرق', 'Variance Value'),
              align: 'end',
              cell: (r) =>
                r.variance_minor !== null && r.variance_minor !== undefined
                  ? displayMoney(
                      r.variance_minor,
                      scope.organization.currency,
                      language,
                    )
                  : '—',
            },
          ] satisfies import('@/components/ui/table').DataColumn<CountLine>[]
        ).filter(
          (column) =>
            showResults ||
            !['expected', 'variance', 'variance_val', 'unit'].includes(
              column.key,
            ),
        )}
      />

      <InventoryError error={command.error} />

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        {!['approved', 'cancelled'].includes(summary.status) && (
          <UIButton
            tone="quiet"
            loading={command.isPending}
            onClick={() => act('count.cancel')}
          >
            {label('إلغاء الجرد', 'Cancel Count')}
          </UIButton>
        )}
        {editable && !reviewing && dedicated && (
          <UIButton disabled={!allSaved} onClick={() => setReviewing(true)}>
            {label('مراجعة الجرد', 'Review Stock Count')}
          </UIButton>
        )}
        {editable && reviewing && dedicated && (
          <UIButton tone="secondary" onClick={() => setReviewing(false)}>
            {label('تصحيح القياسات', 'Correct Measurements')}
          </UIButton>
        )}
        {editable && showResults && !summary.can_approve && (
          <UIButton
            loading={command.isPending}
            disabled={!allSaved}
            onClick={() => act('count.submit')}
          >
            {label('إرسال للاعتماد', 'Submit for Approval')}
          </UIButton>
        )}
        {((summary.status === 'pending' && summary.can_approve) ||
          (editable && showResults && summary.can_approve)) && (
          <UIButton
            disabled={!allSaved}
            loading={command.isPending}
            onClick={() => setConfirmApproval(true)}
          >
            {label('حفظ واعتماد الجرد', 'Save and Approve Count')}
          </UIButton>
        )}
      </div>
      <Dialog
        open={confirmApproval}
        title={label('اعتماد الجرد', 'Approve Stock Count')}
        onClose={() => {
          if (!command.isPending) setConfirmApproval(false);
        }}
      >
        <p>
          {label(
            'سيتم تطبيق فروق الجرد على المخزون الحالي.',
            'Approval applies the counted differences to the current inventory.',
          )}
        </p>
        <InventoryError error={command.error} />
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <UIButton
            tone="secondary"
            disabled={command.isPending}
            onClick={() => setConfirmApproval(false)}
          >
            {label('إلغاء', 'Cancel')}
          </UIButton>
          <UIButton
            loading={command.isPending}
            onClick={() =>
              act(
                summary.status === 'pending'
                  ? 'count.approve'
                  : 'count.finalize',
              )
            }
          >
            {label('حفظ واعتماد الجرد', 'Save and Approve Count')}
          </UIButton>
        </div>
      </Dialog>
    </SectionCard>
  );
}

function RecipeEditorPage({
  scope,
  product,
  onBack,
  onSaved,
}: {
  scope: InventoryScope;
  product: Product;
  onBack: () => void;
  onSaved: () => void;
}) {
  const { label } = useInventoryLabels();
  const menu = useMenu();
  const menuProduct = menu.data?.products.find((p) => p.id === product.id);
  const [variant, setVariant] = useState('');
  const [modifier, setModifier] = useState('');
  const [fulfillment, setFulfillment] = useState('all');

  const recipe = product.recipes.find(
    (r) =>
      (r.variant_id || '') === variant &&
      (r.modifier_id || '') === modifier &&
      r.fulfillment === fulfillment,
  );

  return (
    <section className="grid gap-5">
      <PageHeader
        icon="recipes"
        backAction={onBack}
        breadcrumbs={[
          { label: label('الوصفات', 'Recipes'), onClick: onBack },
          { label: label('تعديل وصفة', 'Edit Recipe') },
        ]}
        title={product.name}
        subtitle={label(
          'إدارة مكونات الوصفة وتكلفتها وهامش الربح',
          'Configure recipe ingredients, quantities, and unit costing',
        )}
      />

      <RecipeForm
        key={variant + modifier + fulfillment}
        scope={scope}
        product={product}
        menuProduct={menuProduct}
        variant={variant}
        onVariant={setVariant}
        modifier={modifier}
        onModifier={setModifier}
        fulfillment={fulfillment}
        onFulfillment={setFulfillment}
        recipe={recipe}
        onCancel={onBack}
        done={onSaved}
      />
    </section>
  );
}

function RecipeForm({
  scope,
  product,
  menuProduct,
  variant,
  onVariant,
  modifier,
  onModifier,
  fulfillment,
  onFulfillment,
  recipe,
  onCancel,
  done,
}: {
  scope: InventoryScope;
  product: Product;
  menuProduct?: MenuProduct;
  variant: string;
  onVariant: (v: string) => void;
  modifier: string;
  onModifier: (m: string) => void;
  fulfillment: string;
  onFulfillment: (f: string) => void;
  recipe?: Recipe;
  onCancel: () => void;
  done: () => void;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const [lines, setLines] = useState<Ingredient[]>(recipe?.ingredients || []);
  const [tracked, setTracked] = useState(recipe?.tracked ?? true);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const items = useInventoryRead<Page<InventoryItem>>(
    scope,
    'items',
    page,
    useDebouncedSearch(search),
    null,
    'active',
  );
  const command = useInventoryCommand(scope, 'management_command');

  const ingredientIds = useMemo(
    () => [...new Set(lines.map((l) => l.item_id))].sort(),
    [lines],
  );
  const costs = useQuery({
    queryKey: [
      'inventory',
      scope.userId,
      scope.organization.organization_id,
      scope.branchId,
      'recipe-costs',
      ingredientIds,
    ],
    enabled: tracked && ingredientIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stock_balances')
        .select('item_id,quantity,value_minor')
        .eq('organization_id', scope.organization.organization_id)
        .eq('branch_id', scope.branchId)
        .in('item_id', ingredientIds);
      if (error) throw error;
      return Object.fromEntries(
        (data ?? [])
          .filter((b) => Number(b.quantity) > 0)
          .map((b) => [b.item_id, Number(b.value_minor) / Number(b.quantity)]),
      );
    },
  });

  const totalCostMinor = useMemo(
    () =>
      tracked &&
      lines.length &&
      lines.every(
        (l) => costs.data?.[l.item_id] != null && Number(l.quantity) > 0,
      )
        ? lines.reduce(
            (sum, l) => sum + Number(l.quantity) * costs.data![l.item_id],
            0,
          )
        : null,
    [lines, costs.data, tracked],
  );

  const sellingMinor = Number(
    (variant
      ? menuProduct?.variants.find((v) => v.id === variant)?.price_minor
      : menuProduct?.price_minor) ?? 0,
  );
  const marginPct =
    !modifier && sellingMinor > 0 && totalCostMinor !== null
      ? ((sellingMinor - totalCostMinor) / sellingMinor) * 100
      : null;

  return (
    <form
      className="grid items-start gap-5 lg:grid-cols-12"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          if (
            await command.execute('recipe.save', {
              product_id: product.id,
              variant_id: variant || null,
              modifier_id: modifier || null,
              fulfillment,
              version: recipe?.version || 0,
              tracked,
              ingredients: tracked
                ? lines.map((l) => ({
                    item_id: l.item_id,
                    quantity: l.quantity,
                    replaces_item_id: l.replaces_item_id || null,
                  }))
                : [],
            })
          )
            done();
        } catch {
          /* Shown via command.error */
        }
      }}
    >
      {/* Left/Main column */}
      <div className="grid gap-5 lg:col-span-8">
        <SectionCard
          title={label('معلومات الوصفة', 'Recipe Info')}
          icon="coffee"
          bodyClassName="grid gap-4"
        >
          <div>
            <span className="mb-2 block text-xs font-bold text-[#3D2E29]">
              {label('الحجم / المتغير', 'Size / Variant')}
            </span>
            <div className="flex flex-wrap gap-2">
              <UIButton
                size="sm"
                tone={variant === '' ? 'primary' : 'secondary'}
                onClick={() => onVariant('')}
              >
                {label('الوصفة الأساسية', 'Base Recipe')}
              </UIButton>
              {product.variants.map((v) => (
                <UIButton
                  key={v.id}
                  size="sm"
                  tone={variant === v.id ? 'primary' : 'secondary'}
                  onClick={() => onVariant(v.id)}
                >
                  {v.name}
                </UIButton>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={label('الإضافة (Modifier)', 'Modifier')}>
              <Select
                value={modifier}
                onChange={(e) => onModifier(e.target.value)}
              >
                <option value="">{label('بدون إضافة', 'No modifier')}</option>
                {product.modifiers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={label('نوع الطلب', 'Fulfillment')}>
              <Select
                value={fulfillment}
                onChange={(e) => onFulfillment(e.target.value)}
              >
                {[
                  ['all', 'الكل', 'All'],
                  ['counter', 'كاونتر', 'Counter'],
                  ['collection', 'استلام', 'Collection'],
                  ['delivery', 'توصيل', 'Delivery'],
                ].map(([val, ar, en]) => (
                  <option key={val} value={val}>
                    {label(ar, en)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {!modifier && (
            <div className="rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5">
              <Switch
                checked={tracked}
                onCheckedChange={setTracked}
                label={label('يتتبع المخزون', 'Stock Tracked')}
                description={label(
                  'ربط هذا المنتج باستهلاك خامات المخزون',
                  'Track ingredient consumption for this recipe',
                )}
              />
            </div>
          )}
        </SectionCard>

        {tracked && (
          <SectionCard
            title={label('المكونات والتكلفة', 'Ingredients & Cost')}
            icon="inventory"
            bodyClassName="grid gap-4"
          >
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
                'ابحثي عن مكوّن لإضافته…',
                'Search ingredient to add…',
              )}
            />

            <InventoryError error={items.error} />

            <div className="flex flex-wrap gap-2">
              {items.data?.rows.map((i) => {
                const added = lines.some((l) => l.item_id === i.id);
                return (
                  <UIButton
                    key={i.id}
                    size="xs"
                    tone={added ? 'soft' : 'secondary'}
                    leadingIcon={added ? 'check' : 'plus'}
                    disabled={added}
                    onClick={() =>
                      setLines([
                        ...lines,
                        {
                          item_id: i.id,
                          name: isArabic && i.name_ar ? i.name_ar : i.name,
                          base_unit: i.base_unit,
                          quantity: '1',
                        },
                      ])
                    }
                  >
                    {isArabic && i.name_ar ? i.name_ar : i.name} ({i.base_unit})
                  </UIButton>
                );
              })}
            </div>
            <InventoryPager
              page={page}
              total={items.data?.total || 0}
              onPage={setPage}
            />

            {lines.length > 0 && (
              <DataTable<Ingredient>
                getRowKey={(l) => l.item_id}
                rows={lines}
                columns={[
                  {
                    key: 'name',
                    header: label('المكوّن', 'Ingredient'),
                    cell: (l) => <strong>{l.name || l.item_id}</strong>,
                  },
                  {
                    key: 'qty',
                    header: label('الكمية', 'Qty'),
                    cell: (l, idx) => (
                      <TextInput
                        type="number"
                        numeric={{ kind: 'quantity', unit: l.base_unit }}
                        required
                        suffix={l.base_unit}
                        className="!h-9 !w-24"
                        value={l.quantity}
                        onChange={(e) =>
                          setLines(
                            lines.map((x, j) =>
                              j === idx
                                ? { ...x, quantity: e.target.value }
                                : x,
                            ),
                          )
                        }
                      />
                    ),
                  },
                  ...(modifier
                    ? [
                        {
                          key: 'replaces',
                          header: label('يستبدل مكوّنًا', 'Replaces'),
                          cell: (l: Ingredient, idx: number) => (
                            <Select
                              className="!h-9 !text-xs"
                              value={l.replaces_item_id || ''}
                              onChange={(e) =>
                                setLines(
                                  lines.map((x, j) =>
                                    j === idx
                                      ? {
                                          ...x,
                                          replaces_item_id:
                                            e.target.value || null,
                                        }
                                      : x,
                                  ),
                                )
                              }
                            >
                              <option value="">
                                {label('إضافة فقط', 'Add only')}
                              </option>
                              {product.recipes
                                .filter(
                                  (r) =>
                                    !r.modifier_id &&
                                    (r.variant_id || '') === variant,
                                )
                                .flatMap((r) => r.ingredients)
                                .filter(
                                  (x, j, a) =>
                                    a.findIndex(
                                      (y) => y.item_id === x.item_id,
                                    ) === j,
                                )
                                .map((x) => (
                                  <option key={x.item_id} value={x.item_id}>
                                    {x.name}
                                  </option>
                                ))}
                            </Select>
                          ),
                        },
                      ]
                    : []),
                  {
                    key: 'cost',
                    header: label('التكلفة المقدرة', 'Est. Cost'),
                    cell: (l) => {
                      const unitCost = costs.data?.[l.item_id];
                      return unitCost != null
                        ? displayMoney(
                            Number(l.quantity || 0) * unitCost,
                            scope.organization.currency,
                            language,
                          )
                        : '—';
                    },
                  },
                  {
                    key: 'del',
                    header: '',
                    align: 'end',
                    cell: (_, idx) => (
                      <UIButton
                        size="icon"
                        tone="quiet"
                        leadingIcon="trash"
                        className="size-8 text-[#B42318]"
                        onClick={() =>
                          setLines(lines.filter((_, j) => j !== idx))
                        }
                      />
                    ),
                  },
                ]}
              />
            )}
          </SectionCard>
        )}
      </div>

      {/* Right/Side Column: Product Card & Cost Summary */}
      <div className="grid gap-5 lg:col-span-4">
        <SectionCard>
          <div className="flex items-center gap-3.5">
            <AppImage
              src={menuProduct?.image}
              alt={product.name}
              size="lg"
              rounded="2xl"
              fallbackIcon="coffee"
            />
            <div className="min-w-0">
              <strong className="block truncate text-base font-extrabold text-[#211613]">
                {product.name}
              </strong>
              <div className="mt-1.5">
                <StatusBadge dot tone={recipe ? 'success' : 'warning'}>
                  {recipe
                    ? `${label('الإصدار', 'Version')} v${recipe.version}`
                    : label('إصدار جديد', 'New recipe')}
                </StatusBadge>
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title={label('ملخص التكلفة والتسعير', 'Cost & Pricing Summary')}
          icon="coins"
          bodyClassName="grid gap-3"
        >
          <div className="flex items-center justify-between text-sm">
            <span className="text-[#7A6E68]">
              {label('إجمالي تكلفة الوصفة', 'Total Recipe Cost')}
            </span>
            <strong className="text-base text-[#4B1519]">
              {totalCostMinor === null
                ? '—'
                : displayMoney(
                    totalCostMinor,
                    scope.organization.currency,
                    language,
                  )}
            </strong>
          </div>
          {sellingMinor > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#7A6E68]">
                {label('سعر البيع', 'Selling Price')}
              </span>
              <strong>
                {displayMoney(
                  sellingMinor,
                  scope.organization.currency,
                  language,
                )}
              </strong>
            </div>
          )}
          {marginPct !== null && (
            <div className="flex items-center justify-between rounded-xl border border-solid border-[#CFE7D6] bg-[#F5FBF7] px-3.5 py-2.5 text-sm">
              <span className="font-semibold text-[#1B6E3E]">
                {label('هامش الربح الإجمالي', 'Gross Margin')}
              </span>
              <strong className="text-base text-[#1B6E3E]">
                {formatPercentage(marginPct, language)}
              </strong>
            </div>
          )}
          <p className="!m-0 text-[11px] leading-relaxed text-[#8A7D77]">
            {label(
              'تُحفظ الكميات بوحدة الصنف الأساسية لكل وحدة مباعة.',
              'Quantities are saved in each ingredient’s base unit per unit sold.',
            )}
          </p>
        </SectionCard>

        <InventoryError error={command.error} />
        <InventoryError error={costs.error} />

        <div className="flex flex-wrap gap-2.5">
          <UIButton tone="secondary" className="flex-1" onClick={onCancel}>
            {label('إلغاء', 'Cancel')}
          </UIButton>
          <UIButton
            type="submit"
            tone="primary"
            leadingIcon="check"
            className="flex-1"
            loading={command.isPending}
            disabled={tracked && !lines.length}
          >
            {label('حفظ الوصفة', 'Save Recipe')}
          </UIButton>
        </div>
      </div>
    </form>
  );
}
