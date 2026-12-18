import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/i18n/i18n-provider';
import { PageHeader } from '@/components/ui/page-header';
import { DataTable } from '@/components/ui/table';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchInput } from '@/components/ui/search-input';
import { InventoryPager } from '@/features/inventory/ui';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { UIButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/modal';
import { StatusBadge } from '@/components/ui/status-badge';
import { ErrorBanner, LoadingState } from '@/components/ui/feedback';
import { formatCurrency, currencyDigits } from '@/lib/number-format';

import { MultiSelectCheckbox } from '@/components/ui/multi-select-checkbox';
import { Switch } from '@/components/ui/switch';

type Kind = 'branch' | 'governorate' | 'zone';
type Row = {
  id?: string;
  branch_id?: string;
  version?: number;
  name_en: string;
  name_ar: string;
  active: boolean;
  code?: string;
  governorate?: string;
  area?: string;
  address?: string;
  phone?: string;
  business_hours?: string;
  delivery_enabled?: boolean;
  pickup_enabled?: boolean;
  instapay_on_collection?: boolean;
  dine_in_enabled?: boolean;
  governorate_id?: string;
  fee_minor?: number;
  notes?: string;
  branch_ids?: string[];
};
type Config = {
  branches: Row[];
  governorates: Row[];
  zones: Row[];
  currency: string;
};
export function OperationsConfig({
  userId,
  mode,
}: {
  userId: string;
  mode: 'branches' | 'zones';
}) {
  const { isArabic, language } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  const client = useQueryClient();
  const [org, setOrg] = useState('');
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [draft, setDraft] = useState<{ kind: Kind; row: Row } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const memberships = useQuery({
    queryKey: ['organization', userId, 'operations-memberships'],
    queryFn: async () => {
      const r = await supabase
        .from('organization_memberships')
        .select('organization_id')
        .eq('user_id', userId)
        .eq('active', true)
        .eq('role', 'owner');
      if (r.error) throw r.error;
      return r.data as { organization_id: string }[];
    },
  });
  const organization = org || memberships.data?.[0]?.organization_id || '';
  const config = useQuery({
    queryKey: ['organization', userId, organization, 'operations-config'],
    enabled: !!organization,
    retry: false,
    queryFn: async () => {
      const r = await supabase.rpc('operations_config', {
        p_org: organization,
      });
      if (r.error) throw r.error;
      return r.data as Config;
    },
  });
  function open(kind: Kind, row?: Row) {
    setError('');
    setDraft({
      kind,
      row: row ?? {
        name_en: '',
        name_ar: '',
        active: true,
        pickup_enabled: true,
        instapay_on_collection: false,
        dine_in_enabled: true,
        branch_ids: [],
      },
    });
  }
  function update(patch: Partial<Row>) {
    setDraft((d) => (d ? { ...d, row: { ...d.row, ...patch } } : null));
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft || busy) return;
    if (
      draft.kind === 'zone' &&
      draft.row.active &&
      !config.data?.branches.some(
        (branch) =>
          branch.active &&
          branch.branch_id &&
          draft.row.branch_ids?.includes(branch.branch_id),
      )
    ) {
      setError(
        label(
          'اختر فرعًا نشطًا واحدًا على الأقل.',
          'Select at least one active branch.',
        ),
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await supabase.rpc('operations_save', {
        p_org: organization,
        p_kind: draft.kind,
        p:
          draft.kind === 'zone'
            ? {
                id: draft.row.id,
                version: draft.row.version,
                name_en: draft.row.name_en,
                name_ar: draft.row.name_ar,
                governorate_id: draft.row.governorate_id,
                fee_minor: draft.row.fee_minor,
                branch_ids: draft.row.branch_ids ?? [],
                notes: draft.row.notes,
                active: draft.row.active,
              }
            : { ...draft.row, id: draft.row.id ?? draft.row.branch_id },
      });
      if (r.error) throw r.error;
      await Promise.all([
        client.invalidateQueries({ queryKey: ['organization'] }),
        client.invalidateQueries({ queryKey: ['inventory-access'] }),
        client.invalidateQueries({ queryKey: ['menu'] }),
        client.invalidateQueries({ queryKey: ['counter-inventory'] }),
      ]);
      setDraft(null);
    } catch (e) {
      setError(
        (e as { message?: string })?.message ??
          label('تعذر الحفظ', 'Unable to save'),
      );
    } finally {
      setBusy(false);
    }
  }
  const [governorate, setGovernorate] = useState('');
  const [branch, setBranch] = useState('');
  const [pages, setPages] = useState<Partial<Record<Kind, number>>>({});
  const matches = (r: Row) =>
    (activeFilter === 'all' || r.active === (activeFilter === 'active')) &&
    [r.name_en, r.name_ar, r.code, r.area, r.governorate, r.address, r.phone]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  const name = (r: Row) =>
    isArabic ? r.name_ar || r.name_en : r.name_en || r.name_ar;
  const currency = config.data?.currency ?? 'EGP';
  const divisor = 10 ** currencyDigits(currency);
  const field = (key: keyof Row, ar: string, en: string, required = false) => (
    <Field label={label(ar, en)} required={required}>
      <TextInput
        value={String(draft?.row[key] ?? '')}
        onChange={(e) => update({ [key]: e.target.value })}
        required={required}
      />
    </Field>
  );
  const toggle = (
    key:
      | 'active'
      | 'delivery_enabled'
      | 'pickup_enabled'
      | 'dine_in_enabled'
      | 'instapay_on_collection',
    ar: string,
    en: string,
  ) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={!!draft?.row[key]}
        onChange={(e) => update({ [key]: e.target.checked })}
      />
      {label(ar, en)}
    </label>
  );
  if (memberships.isPending || (config.isPending && !!organization))
    return <LoadingState label={label('جاري التحميل', 'Loading')} />;
  if (memberships.isError || config.isError)
    return (
      <ErrorBanner
        message={
          (memberships.error ?? config.error)?.message ??
          label('تعذر التحميل', 'Unable to load')
        }
      />
    );
  const branches = config.data?.branches ?? [];
  const governorates = config.data?.governorates ?? [];
  const zones = config.data?.zones ?? [];
  const editColumn = (kind: Kind) => ({
    key: 'actions',
    header: label('الإجراءات', 'Actions'),
    align: 'end' as const,
    cell: (row: Row) => (
      <UIButton
        size="xs"
        tone="secondary"
        leadingIcon="edit"
        onClick={() => open(kind, row)}
      >
        {label('تعديل', 'Edit')}
      </UIButton>
    ),
  });
  const nameColumn = {
    key: 'name',
    header: label('الاسم', 'Name'),
    cell: name,
  };
  const statusColumn = {
    key: 'status',
    header: label('الحالة', 'Status'),
    cell: (row: Row) => (
      <StatusBadge dot tone={row.active ? 'success' : 'neutral'}>
        {row.active ? label('نشط', 'Active') : label('غير نشط', 'Inactive')}
      </StatusBadge>
    ),
  };
  const pageSize = 20;
  const tablePage = (kind: Kind, rows: Row[]) => {
    const page = Math.min(
      pages[kind] ?? 1,
      Math.max(1, Math.ceil(rows.length / pageSize)),
    );
    return {
      rows: rows.slice((page - 1) * pageSize, page * pageSize),
      count: rows.length,
      getRowKey: (row: Row) => (row.id ?? row.branch_id)!,
      footer: (
        <InventoryPager
          page={page}
          total={rows.length}
          onPage={(next) =>
            setPages((current) => ({ ...current, [kind]: next }))
          }
        />
      ),
    };
  };
  return (
    <div className="grid gap-4">
      <PageHeader
        icon="settings"
        actions={
          organization && (
            <>
              {mode === 'zones' && (
                <UIButton
                  tone="secondary"
                  size="sm"
                  leadingIcon="plus"
                  onClick={() => open('governorate')}
                >
                  {label('إضافة محافظة', 'Add Governorate')}
                </UIButton>
              )}
              <UIButton
                size="sm"
                leadingIcon="plus"
                onClick={() => open(mode === 'branches' ? 'branch' : 'zone')}
              >
                {mode === 'branches'
                  ? label('إضافة فرع', 'Add Branch')
                  : label('إضافة منطقة توصيل', 'Add Delivery Area')}
              </UIButton>
            </>
          )
        }
        title={
          mode === 'branches'
            ? label('الفروع', 'Branches')
            : label('مناطق التوصيل', 'Delivery Zones')
        }
        subtitle={label(
          'إدارة إعدادات التشغيل',
          'Manage operational configuration',
        )}
      />
      {(memberships.data?.length ?? 0) > 1 && (
        <Select
          value={organization}
          onChange={(e) => {
            setOrg(e.target.value);
            setDraft(null);
            setGovernorate('');
            setBranch('');
            setPages({});
          }}
        >
          {memberships.data?.map((m) => (
            <option key={m.organization_id} value={m.organization_id}>
              {m.organization_id}
            </option>
          ))}
        </Select>
      )}
      <FilterBar searchFilters={mode === 'zones' ? 3 : 2}>
        <SearchInput
          aria-label={label('بحث', 'Search')}
          placeholder={label('بحث', 'Search')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPages({});
          }}
        />
        <Select
          aria-label={label('الحالة', 'Status')}
          value={activeFilter}
          onChange={(e) => {
            setActiveFilter(e.target.value);
            setPages({});
          }}
        >
          <option value="all">{label('جميع الحالات', 'All statuses')}</option>
          <option value="active">{label('نشط', 'Active')}</option>
          <option value="inactive">{label('غير نشط', 'Inactive')}</option>
        </Select>
        {mode === 'zones' && (
          <>
            <Select
              aria-label={label('المحافظة', 'Governorate')}
              value={governorate}
              onChange={(e) => {
                setGovernorate(e.target.value);
                setPages({});
              }}
            >
              <option value="">
                {label('جميع المحافظات', 'All governorates')}
              </option>
              {governorates.map((row) => (
                <option key={row.id} value={row.id}>
                  {name(row)}
                </option>
              ))}
            </Select>
            <Select
              aria-label={label('الفرع', 'Branch')}
              value={branch}
              onChange={(e) => {
                setBranch(e.target.value);
                setPages({});
              }}
            >
              <option value="">{label('جميع الفروع', 'All branches')}</option>
              {branches.map((row) => (
                <option key={row.branch_id} value={row.branch_id}>
                  {name(row)}
                </option>
              ))}
            </Select>
          </>
        )}
      </FilterBar>
      {mode === 'branches' ? (
        <DataTable<Row>
          {...tablePage('branch', branches.filter(matches))}
          columns={[
            nameColumn,
            {
              key: 'code',
              header: label('كود الفرع', 'Branch code'),
              cell: (row) => <bdi>{row.code || '—'}</bdi>,
            },
            {
              key: 'address',
              header: label('العنوان', 'Address'),
              cell: (row) => row.address || '—',
            },
            {
              key: 'phone',
              header: label('الهاتف', 'Phone'),
              cell: (row) => <bdi>{row.phone || '—'}</bdi>,
            },
            statusColumn,
            editColumn('branch'),
          ]}
        />
      ) : (
        <>
          <DataTable<Row>
            title={label('المحافظات', 'Governorates')}
            {...tablePage(
              'governorate',
              governorates.filter(
                (row) =>
                  matches(row) && (!governorate || row.id === governorate),
              ),
            )}
            columns={[
              nameColumn,
              {
                key: 'area_count',
                header: label('عدد المناطق', 'Delivery areas'),
                cell: (row) =>
                  zones.filter((zone) => zone.governorate_id === row.id).length,
              },
              statusColumn,
              editColumn('governorate'),
            ]}
          />
          <DataTable<Row>
            title={label('مناطق التوصيل', 'Delivery Areas')}
            {...tablePage(
              'zone',
              zones.filter(
                (row) =>
                  matches(row) &&
                  (!governorate || row.governorate_id === governorate) &&
                  (!branch || row.branch_ids?.includes(branch)),
              ),
            )}
            columns={[
              nameColumn,
              {
                key: 'governorate',
                header: label('المحافظة', 'Governorate'),
                cell: (row) => {
                  const parent = governorates.find(
                    (entry) => entry.id === row.governorate_id,
                  );
                  return parent ? name(parent) : '—';
                },
              },
              {
                key: 'branches',
                header: label('الفروع', 'Branches'),
                cell: (row) =>
                  branches
                    .filter(
                      (entry) =>
                        entry.branch_id &&
                        row.branch_ids?.includes(entry.branch_id),
                    )
                    .map(name)
                    .join(' · ') || '—',
              },
              {
                key: 'fee',
                header: label('رسوم التوصيل', 'Delivery fee'),
                cell: (row) =>
                  row.fee_minor == null
                    ? '—'
                    : formatCurrency(
                        Number(row.fee_minor) / divisor,
                        currency,
                        language,
                      ),
              },
              statusColumn,
              editColumn('zone'),
            ]}
          />
        </>
      )}
      <Dialog
        open={!!draft}
        title={
          draft?.kind === 'branch'
            ? draft.row.branch_id
              ? label('تعديل الفرع', 'Edit Branch')
              : label('إضافة فرع', 'Add Branch')
            : draft?.kind === 'governorate'
              ? draft.row.id
                ? label('تعديل المحافظة', 'Edit Governorate')
                : label('إضافة محافظة', 'Add Governorate')
              : draft?.row.id
                ? label('تعديل منطقة التوصيل', 'Edit Delivery Area')
                : label('إضافة منطقة توصيل', 'Add Delivery Area')
        }
        onClose={() => {
          if (!busy) setDraft(null);
        }}
        footer={
          <>
            <UIButton
              tone="secondary"
              onClick={() => setDraft(null)}
              disabled={busy}
            >
              {label('إلغاء', 'Cancel')}
            </UIButton>
            <UIButton type="submit" form="operations-form" loading={busy}>
              {label('حفظ', 'Save')}
            </UIButton>
          </>
        }
      >
        {draft && (
          <form id="operations-form" onSubmit={save} className="grid gap-3">
            {error && <ErrorBanner message={error} />}
            <div className="grid gap-3 sm:grid-cols-2">
              {' '}
              {field('name_ar', 'الاسم بالعربية', 'Arabic name', true)}
              {field('name_en', 'الاسم بالإنجليزية', 'English name', true)}
            </div>
            {draft.kind === 'branch' && (
              <>
                {field('code', 'كود الفرع', 'Branch code', true)}
                {field('governorate', 'المحافظة', 'Governorate')}
                {field('area', 'المنطقة', 'Area')}
                {field('address', 'العنوان', 'Address')}
                {field('phone', 'الهاتف', 'Phone')}
                {field('business_hours', 'ساعات العمل', 'Business hours')}
                {toggle('delivery_enabled', 'التوصيل', 'Delivery')}
                {toggle('pickup_enabled', 'الاستلام', 'Pickup')}
                {toggle(
                  'instapay_on_collection',
                  'إنستا باي عند الاستلام',
                  'InstaPay on collection',
                )}
                {toggle('dine_in_enabled', 'داخل الفرع', 'Dine-in')}
              </>
            )}
            {draft.kind === 'zone' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={label('المحافظة', 'Governorate')} required>
                    <Select
                      required
                      value={draft.row.governorate_id ?? ''}
                      onChange={(e) =>
                        update({ governorate_id: e.target.value })
                      }
                    >
                      <option value="">{label('اختر', 'Choose')}</option>
                      {config.data?.governorates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {name(g)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={
                      label('رسوم التوصيل', 'Delivery fee') +
                      ' (' +
                      currency +
                      ')'
                    }
                    required
                  >
                    <TextInput
                      type="number"
                      min="0"
                      max={1000000000 / divisor}
                      step={1 / divisor}
                      value={
                        draft.row.fee_minor == null
                          ? ''
                          : draft.row.fee_minor / divisor
                      }
                      onChange={(e) =>
                        update({
                          fee_minor:
                            e.target.value === ''
                              ? undefined
                              : Math.round(Number(e.target.value) * divisor),
                        })
                      }
                      required
                    />
                  </Field>
                </div>
                <MultiSelectCheckbox
                  placeholder={label('اختر الفروع', 'Select branches')}
                  searchLabel={label('ابحث عن فرع', 'Search branches')}
                  selectAllLabel={label(
                    'اختيار كل الفروع النشطة',
                    'Select all active branches',
                  )}
                  removeLabel={(branch) => label('إزالة ', 'Remove ') + branch}
                  emptyLabel={label(
                    'لا توجد فروع مطابقة',
                    'No matching branches',
                  )}
                  value={draft.row.branch_ids ?? []}
                  onChange={(branch_ids) => update({ branch_ids })}
                  options={branches
                    .filter(
                      (branch) =>
                        branch.active ||
                        (branch.branch_id &&
                          draft.row.branch_ids?.includes(branch.branch_id)),
                    )
                    .map((branch) => ({
                      id: branch.branch_id!,
                      label:
                        name(branch) +
                        (branch.active
                          ? ''
                          : label(' (غير نشط)', ' (Inactive)')),
                      retainedOnly: !branch.active,
                    }))}
                />
                {field('notes', 'ملاحظات (اختياري)', 'Notes (optional)')}
                <Switch
                  checked={draft.row.active}
                  onCheckedChange={(active) => update({ active })}
                  label={label('نشط', 'Active')}
                />
              </>
            )}
            {draft.kind !== 'zone' && toggle('active', 'نشط', 'Active')}
          </form>
        )}
      </Dialog>
    </div>
  );
}
