import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { TextArea } from '@/components/ui/textarea';
import { SectionCard } from '@/components/ui/section-card';
import { NoticeBanner } from '@/components/ui/feedback';
import { useMenu } from '@/features/catalog/hooks/use-menu';
import { api } from '@/services/api';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

export function Settings() {
  const tr = useCopy();
  const { isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  const menu = useMenu(),
    client = useQueryClient();
  const [message, setMessage] = useState('');
  const [savingId, setSavingId] = useState('');

  return (
    <div className="grid gap-4">
      {menu.data?.branches.map((b) => (
        <SectionCard
          key={b.id}
          title={tr(b.name)}
          subtitle={label(
            'إعدادات الدفع عبر إنستاباي والاحتفاظ بالإيصالات',
            'InstaPay transfer instructions and receipt retention policy',
          )}
          icon="store"
        >
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingId(b.id);
              const data = new FormData(e.currentTarget);
              try {
                await api('menu_save', {
                  entity: 'branches',
                  record: {
                    id: b.id,
                    instapay_details: null,
                    receipt_retention_days: Number(data.get('days')),
                  },
                });
                await client.invalidateQueries({ queryKey: ['menu'] });
                setMessage('Settings saved.');
              } catch (e) {
                setMessage(String(e));
              } finally {
                setSavingId('');
              }
            }}
          >
            <Field
              label={tr('InstaPay transfer details')}
              hint={label(
                'الدفع عبر الموقع متوقف مؤقتًا. تم حفظ الإعدادات الحالية بأمان لحين إعادة التفعيل.',
                'Online payments are paused. Existing instructions are preserved securely for reactivation.',
              )}
            >
              <TextArea
                name="details"
                disabled
                maxLength={500}
                defaultValue={b.instapay_details ?? ''}
              />
            </Field>
            <Field label={tr('Receipt retention (days)')}>
              <TextInput
                name="days"
                type="number"
                numeric={{ kind: 'integer' }}
                min="3"
                max="30"
                className="max-w-40"
                defaultValue={b.receipt_retention_days}
              />
            </Field>
            <div>
              <UIButton
                type="submit"
                tone="primary"
                leadingIcon="check"
                loading={savingId === b.id}
              >
                {tr('Save settings')}
              </UIButton>
            </div>
          </form>
        </SectionCard>
      ))}
      {message && (
        <NoticeBanner tone="success" icon="checkCircle">
          {tr(message)}
        </NoticeBanner>
      )}
    </div>
  );
}
