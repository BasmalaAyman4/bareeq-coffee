import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SectionCard } from '@/components/ui/section-card';
import { UIButton } from '@/components/ui/button';
import { useI18n } from '@/i18n/i18n-provider';
import { api } from '@/services/api';

type Settings = {
  enabled: boolean;
  print_qr: boolean;
  sound: boolean;
  push: boolean;
  order_types: string[];
};

export function BuzzerSettings({ organizationId }: { organizationId: string }) {
  const { isArabic } = useI18n();
  const l = (en: string, ar: string) => (isArabic ? ar : en);
  const client = useQueryClient();
  const key = ['buzzer-settings', organizationId];
  const query = useQuery({
    queryKey: key,
    queryFn: () =>
      api<Settings>('buzzer_settings', { organization_id: organizationId }),
    retry: false,
  });
  const [draft, setDraft] = useState<Settings>();
  const value = draft ?? query.data;
  const save = useMutation({
    mutationFn: (settings: Settings) =>
      api<Settings>('buzzer_settings', {
        organization_id: organizationId,
        settings,
      }),
    onSuccess: (settings) => {
      client.setQueryData(key, settings);
      setDraft(undefined);
    },
  });
  const options = [
    ['enabled', l('Enable Digital Buzzer', 'تفعيل التنبيه الرقمي')],
    [
      'print_qr',
      l('Print tracking QR code on receipts', 'طباعة رمز المتابعة على الإيصال'),
    ],
    [
      'sound',
      l('Enable customer sound notifications', 'تفعيل التنبيه الصوتي للعملاء'),
    ],
    [
      'push',
      l(
        'Enable supported browser push notifications',
        'تفعيل إشعارات المتصفحات المدعومة',
      ),
    ],
  ] as const;
  const types = [
    ['dine_in', l('Dine-in', 'داخل المقهى')],
    ['takeaway', l('Takeaway', 'سفري')],
    ['counter', l('Counter pickup', 'استلام من الكاونتر')],
  ];
  return (
    <SectionCard title={l('Digital Order Tracking', 'متابعة الطلبات الرقمية')}>
      {value ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft && !save.isPending) save.mutate(draft);
          }}
        >
          {options.map(([name, label]) => (
            <label key={name} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={value[name]}
                disabled={save.isPending}
                onChange={(event) =>
                  setDraft({ ...value, [name]: event.target.checked })
                }
              />
              {label}
            </label>
          ))}
          <fieldset className="flex flex-wrap gap-3">
            <legend className="mb-2 font-semibold">
              {l('Applicable order types', 'أنواع الطلبات المشمولة')}
            </legend>
            {types.map(([name, label]) => (
              <label key={name} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={value.order_types.includes(name)}
                  disabled={save.isPending}
                  onChange={(event) =>
                    setDraft({
                      ...value,
                      order_types: event.target.checked
                        ? [...value.order_types, name]
                        : value.order_types.filter((type) => type !== name),
                    })
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div>
            <UIButton
              type="submit"
              loading={save.isPending}
              disabled={!draft || save.isPending}
            >
              {l('Save tracking settings', 'حفظ إعدادات المتابعة')}
            </UIButton>
          </div>
          {save.isError && (
            <p role="alert">
              {l(
                'Could not save tracking settings.',
                'تعذّر حفظ إعدادات المتابعة.',
              )}
            </p>
          )}
          {save.isSuccess && !draft && (
            <p role="status">
              {l('Tracking settings saved.', 'تم حفظ إعدادات المتابعة.')}
            </p>
          )}
        </form>
      ) : query.isError ? (
        <div role="alert">
          {l(
            'Tracking settings could not load.',
            'تعذّر تحميل إعدادات المتابعة.',
          )}{' '}
          <UIButton tone="secondary" onClick={() => void query.refetch()}>
            {l('Retry', 'إعادة المحاولة')}
          </UIButton>
        </div>
      ) : (
        <p role="status">
          {l('Loading tracking settings…', 'جارٍ تحميل إعدادات المتابعة…')}
        </p>
      )}
    </SectionCard>
  );
}
