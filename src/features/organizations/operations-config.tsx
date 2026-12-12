import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/i18n/i18n-provider';
import { PageHeader } from '@/components/ui/page-header';
import { SectionCard } from '@/components/ui/section-card';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { UIButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/modal';
import { StatusBadge } from '@/components/ui/status-badge';
import { ErrorBanner, LoadingState } from '@/components/ui/feedback';
import { formatCurrency, currencyDigits } from '@/lib/number-format';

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
  minimum_minor?: number;
  estimated_minutes?: number;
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
    setBusy(true);
    setError('');
    try {
      const r = await supabase.rpc('operations_save', {
        p_org: organization,
        p_kind: draft.kind,
        p: { ...draft.row, id: draft.row.id ?? draft.row.branch_id },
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
  const matches = (r: Row) =>
    (activeFilter === 'all' || r.active === (activeFilter === 'active')) &&
    [r.name_en, r.name_ar, r.code, r.area, r.governorate]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  const name = (r: Row) => (isArabic ? r.name_ar : r.name_en);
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
  return (
    <div className="grid gap-4">
      <PageHeader
        icon="settings"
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
          }}
        >
          {memberships.data?.map((m) => (
            <option key={m.organization_id} value={m.organization_id}>
              {m.organization_id}
            </option>
          ))}
        </Select>
      )}
      <div className="flex flex-wrap gap-2">
        <TextInput
          placeholder={label('بحث', 'Search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          value={activeFilter}
          onChange={(e) => setActiveFilter(e.target.value)}
        >
          <option value="all">{label('الكل', 'All')}</option>
          <option value="active">{label('نشط', 'Active')}</option>
          <option value="inactive">{label('غير نشط', 'Inactive')}</option>
        </Select>
        <UIButton onClick={() => open(mode === 'branches' ? 'branch' : 'zone')}>
          {mode === 'branches'
            ? label('إضافة فرع', 'Add branch')
            : label('إضافة منطقة', 'Add zone')}
        </UIButton>
        {mode === 'zones' && (
          <UIButton tone="secondary" onClick={() => open('governorate')}>
            {label('إضافة محافظة', 'Add governorate')}
          </UIButton>
        )}
      </div>
      {mode === 'zones' && (
        <SectionCard title={label('المحافظات', 'Governorates')}>
          <div className="grid gap-2">
            {config.data?.governorates.filter(matches).map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b p-2"
              >
                <span>{name(r)}</span>
                <StatusBadge tone={r.active ? 'success' : 'neutral'}>
                  {r.active
                    ? label('نشط', 'Active')
                    : label('غير نشط', 'Inactive')}
                </StatusBadge>
                <UIButton
                  tone="secondary"
                  size="sm"
                  onClick={() => open('governorate', r)}
                >
                  {label('تعديل', 'Edit')}
                </UIButton>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
      <SectionCard
        title={
          mode === 'branches'
            ? label('الفروع', 'Branches')
            : label('المناطق', 'Delivery areas')
        }
      >
        <div className="grid gap-2">
          {(mode === 'branches' ? config.data?.branches : config.data?.zones)
            ?.filter(matches)
            .map((r) => (
              <div
                key={r.id ?? r.branch_id}
                className="flex flex-wrap items-center justify-between gap-3 border-b p-3"
              >
                <div>
                  <strong>{name(r)}</strong>
                  <p className="text-xs text-[#7A6E68]">
                    {mode === 'branches'
                      ? [r.code, r.area, r.address].filter(Boolean).join(' · ')
                      : formatCurrency(
                          Number(r.fee_minor ?? 0) / divisor,
                          currency,
                          language,
                        )}
                  </p>
                </div>
                <StatusBadge tone={r.active ? 'success' : 'neutral'}>
                  {r.active
                    ? label('نشط', 'Active')
                    : label('غير نشط', 'Inactive')}
                </StatusBadge>
                <UIButton
                  tone="secondary"
                  size="sm"
                  onClick={() =>
                    open(mode === 'branches' ? 'branch' : 'zone', r)
                  }
                >
                  {label('تعديل', 'Edit')}
                </UIButton>
              </div>
            ))}
        </div>
      </SectionCard>
      <Dialog
        open={!!draft}
        title={label('إعدادات التشغيل', 'Operational settings')}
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
            {field('name_en', 'الاسم بالإنجليزية', 'English name', true)}
            {field('name_ar', 'الاسم بالعربية', 'Arabic name', true)}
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
                <Field label={label('المحافظة', 'Governorate')} required>
                  <Select
                    required
                    value={draft.row.governorate_id ?? ''}
                    onChange={(e) => update({ governorate_id: e.target.value })}
                  >
                    <option value="">{label('اختر', 'Choose')}</option>
                    {config.data?.governorates.map((g) => (
                      <option key={g.id} value={g.id}>
                        {name(g)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {(['fee_minor', 'minimum_minor'] as const).map((key) => (
                  <Field
                    key={key}
                    label={
                      key === 'fee_minor'
                        ? label('رسوم التوصيل', 'Delivery fee')
                        : label('الحد الأدنى', 'Minimum order')
                    }
                    required
                  >
                    <TextInput
                      type="number"
                      min="0"
                      step={1 / divisor}
                      value={Number(draft.row[key] ?? 0) / divisor}
                      onChange={(e) =>
                        update({
                          [key]: Math.round(Number(e.target.value) * divisor),
                        })
                      }
                      required
                    />
                  </Field>
                ))}
                {field(
                  'estimated_minutes',
                  'الوقت بالدقائق',
                  'Estimated minutes',
                )}
                {field('notes', 'ملاحظات', 'Notes')}
                <Field label={label('الفروع', 'Serving branches')}>
                  {config.data?.branches.map((b) => (
                    <label key={b.branch_id} className="flex gap-2">
                      <input
                        type="checkbox"
                        checked={draft.row.branch_ids?.includes(b.branch_id!)}
                        onChange={(e) =>
                          update({
                            branch_ids: e.target.checked
                              ? [...(draft.row.branch_ids ?? []), b.branch_id!]
                              : draft.row.branch_ids?.filter(
                                  (id) => id !== b.branch_id,
                                ),
                          })
                        }
                      />
                      {name(b)}
                    </label>
                  ))}
                </Field>
              </>
            )}
            {toggle('active', 'نشط', 'Active')}
          </form>
        )}
      </Dialog>
    </div>
  );
}
