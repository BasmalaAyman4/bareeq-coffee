import { useI18n, useCopy } from '@/i18n/i18n-provider';
import { catalogLabel } from '@/i18n/catalog-label';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import { useMoney } from '@/i18n/use-money';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { FilterBar } from '@/components/ui/filter-bar';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { UIButton } from '@/components/ui/button';
import {
  ErrorBanner,
  LoadingState,
  NoticeBanner,
} from '@/components/ui/feedback';
import { AppIcon } from '@/components/ui/icon';

export function DailyReport() {
  const tr = useCopy();
  const money = useMoney();
  const { isArabic, language } = useI18n();
  const label = (en: string, ar: string) => (isArabic ? ar : en);
  const branchOptions = useQuery({
    queryKey: ['report', 'branches'],
    queryFn: async () => {
      const r = await supabase.rpc('report_branch_options');
      if (r.error) throw r.error;
      return r.data as {
        id: string;
        name: string;
        active: boolean;
        timezone: string;
      }[];
    },
  });
  const [chosenDay, setDay] = useState('');
  const [branch, setBranch] = useState('');
  const selectedBranch =
    branchOptions.data?.find((b) => b.id === branch) ?? branchOptions.data?.[0];
  const branchId = selectedBranch?.id;
  const day =
    chosenDay ||
    new Intl.DateTimeFormat('en-CA', {
      timeZone: selectedBranch?.timezone ?? 'UTC',
    }).format(new Date());
  const report = useQuery({
    queryKey: ['report', day, branchId],
    enabled: !!branchId,
    queryFn: () => api('report', { day, branch_id: branchId }),
    refetchInterval: 15000,
  });
  const r = report.data;

  return (
    <section className="grid gap-5">
      <PageHeader
        icon="reports"
        title={label('Reports & Analytics', 'التقارير والتحليلات')}
        subtitle={label(
          'Daily orders, fulfillment and confirmed collections in branch time',
          'ملخص الطلبات اليومية والتحصيل المؤكد بتوقيت الفرع',
        )}
        actions={
          <UIButton
            tone="secondary"
            size="sm"
            leadingIcon="printer"
            onClick={() => window.print()}
          >
            {label('Print Report', 'طباعة التقرير')}
          </UIButton>
        }
      />

      <FilterBar>
        <Field label={label('Day', 'اليوم')} className="sm:w-52">
          <TextInput
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </Field>
        <Field label={label('Branch', 'الفرع')} className="sm:w-56">
          <Select
            leadingIcon="store"
            value={branchId ?? ''}
            onChange={(e) => setBranch(e.target.value)}
          >
            {branchOptions.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {catalogLabel(b, language)}
                {!b.active ? label(' (inactive)', ' (غير نشط)') : ''}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-end lg:ms-auto">
          <UIButton
            tone="secondary"
            leadingIcon="refresh"
            loading={report.isFetching}
            onClick={() => report.refetch()}
          >
            {label('Refresh', 'تحديث')}
          </UIButton>
        </div>
      </FilterBar>
      {branchOptions.isError && (
        <ErrorBanner
          message={label(
            'Unable to load authorized branches.',
            'تعذر تحميل الفروع المصرح بها.',
          )}
          onRetry={() => branchOptions.refetch()}
        />
      )}

      {report.isPending && (
        <LoadingState label={label('Loading report…', 'جاري تحميل التقرير…')} />
      )}

      {report.isError && (
        <ErrorBanner
          message={label(
            'Report unavailable. Try again.',
            'تعذر تحميل التقرير. حاول مرة أخرى.',
          )}
          onRetry={() => report.refetch()}
          retryLabel={label('Retry', 'إعادة المحاولة')}
        />
      )}

      {r && (
        <>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard
              icon="store"
              label={label('Counter orders', 'طلبات الكاونتر')}
              value={r.counter_count ?? '—'}
              subtitle={label(
                'Orders created on this day, excluding cancelled orders.',
                'الطلبات المسجلة في اليوم المختار، بدون الملغي.',
              )}
            />
            <StatCard
              icon="orders"
              label={label('Website orders', 'طلبات الموقع')}
              value={r.web_count ?? '—'}
              subtitle={label(
                'Submitted orders, excluding cancelled, rejected and missing-receipt orders.',
                'الطلبات المرسلة، بدون الملغي والمرفوض والمنتظر إيصالًا.',
              )}
            />
            <StatCard
              tone="brand"
              icon="coins"
              label={label('Money collected', 'الفلوس المتحصّلة')}
              value={
                r.collected_minor === undefined
                  ? '—'
                  : tr(money(r.collected_minor, r.currency))
              }
              subtitle={label(
                'Payments confirmed on this day, including delivery. Not profit.',
                'المدفوعات المؤكد تحصيلها في اليوم المختار، شاملة التوصيل. وليست صافي الربح.',
              )}
            />
            {r.inventory_consumption_minor !== undefined && (
              <StatCard
                icon="inventory"
                label={label('Order consumption cost', 'تكلفة استهلاك الطلبات')}
                value={tr(money(r.inventory_consumption_minor, r.currency))}
                subtitle={label(
                  'Historical ingredient costs recorded on this day; not gross profit.',
                  'تكلفة الخامات المسجلة عند الاستهلاك في اليوم المحدد؛ ليست صافي الربح.',
                )}
              />
            )}
            {r.uncollected_minor !== undefined && (
              <StatCard
                icon="payments"
                label={label(
                  'Uncollected order value',
                  'قيمة الطلبات غير المحصلة',
                )}
                value={money(r.uncollected_minor, r.currency)}
                subtitle={label(
                  'Orders placed on the selected day and not yet collected.',
                  'الطلبات المسجلة في اليوم المحدد والتي لم تُحصّل بعد.',
                )}
              />
            )}
            {r.delivery_minor !== undefined && (
              <StatCard
                icon="orders"
                label={label('Delivery fees booked', 'رسوم التوصيل المسجلة')}
                value={money(r.delivery_minor, r.currency)}
              />
            )}
            {r.cancelled_count !== undefined && (
              <StatCard
                icon="xCircle"
                label={label('Cancelled orders', 'الطلبات الملغاة')}
                value={r.cancelled_count}
              />
            )}
          </section>

          <SectionCard
            title={label(
              'Collected by payment method',
              'تفصيل الفلوس المتحصّلة',
            )}
            icon="payments"
            bodyClassName="grid gap-3"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ['collected_cash_minor', 'Cash', 'كاش', 'coins'],
                  [
                    'collected_card_minor',
                    'Card / Fawry',
                    'فيزا / فوري',
                    'creditCard',
                  ],
                  [
                    'collected_instapay_minor',
                    'InstaPay',
                    'إنستاباي',
                    'payments',
                  ],
                ] as const
              ).map(([key, en, ar, icon]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-4"
                >
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#3D2E29]">
                    <AppIcon name={icon} size={16} className="text-[#741F28]" />
                    {label(en, ar)}
                  </span>
                  <strong className="text-base font-extrabold text-[#211613]">
                    {r[key] === undefined ? '—' : tr(money(r[key], r.currency))}
                  </strong>
                </div>
              ))}
            </div>

            <NoticeBanner tone="info" icon="info">
              {label(
                'Dates follow the branch timezone. Order counts use the order date; collections use the payment date.',
                'التوقيت حسب الفرع. عدد الطلبات حسب تاريخ إنشائها، والتحصيل حسب تاريخ تأكيد الدفع.',
              )}
            </NoticeBanner>
          </SectionCard>
        </>
      )}
    </section>
  );
}
