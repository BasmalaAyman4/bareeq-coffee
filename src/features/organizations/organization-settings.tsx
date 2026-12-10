import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/i18n/i18n-provider';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { UIButton } from '@/components/ui/button';
import { SectionCard } from '@/components/ui/section-card';
import {
  ErrorBanner,
  LoadingState,
  NoticeBanner,
} from '@/components/ui/feedback';
import { StatusBadge } from '@/components/ui/status-badge';
import { BuzzerSettings } from '@/features/orders/components/buzzer-settings';
import type {
  OrganizationSettings as Settings,
  OrganizationMembership,
} from './types';

export function OrganizationSettings({ userId }: { userId: string }) {
  const { isArabic } = useI18n();
  const [saved, setSaved] = useState(false);
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  const query = useQuery({
    queryKey: ['organization', userId, 'settings'],
    retry: false,
    queryFn: async () => {
      const membership = await supabase
        .from('organization_memberships')
        .select('organization_id,user_id,role,active,all_branches')
        .eq('user_id', userId)
        .eq('active', true);
      if (
        membership.error &&
        ['42P01', 'PGRST205'].includes(membership.error.code)
      )
        return [];
      if (membership.error) throw membership.error;
      const rows = (membership.data as OrganizationMembership[]).filter(
        (m) => m.role === 'owner',
      );
      if (!rows.length) return [];
      const result = await supabase
        .from('organization_settings')
        .select('*')
        .in(
          'organization_id',
          rows.map((m) => m.organization_id),
        );
      if (result.error) throw result.error;
      return result.data as Settings[];
    },
  });

  if (query.isPending) {
    return (
      <LoadingState
        label={label('تحميل بيانات الشركة…', 'Loading business details…')}
      />
    );
  }
  if (query.isError) {
    return (
      <ErrorBanner
        message={label(
          'تعذر تحميل بيانات الشركة.',
          'Could not load business details.',
        )}
        onRetry={() => query.refetch()}
        retryLabel={label('إعادة المحاولة', 'Retry')}
      />
    );
  }

  return (
    <div className="grid gap-4">
      {saved && (
        <NoticeBanner tone="success" icon="checkCircle">
          {label('تم حفظ بيانات الشركة.', 'Business details saved.')}
        </NoticeBanner>
      )}
      {query.data.map((settings) => (
        <div className="grid gap-4" key={settings.organization_id}>
          <OrganizationForm
            key={settings.version}
            settings={settings}
            userId={userId}
            onSaved={() => setSaved(true)}
          />
          <BuzzerSettings organizationId={settings.organization_id} />
        </div>
      ))}
    </div>
  );
}

function OrganizationForm({
  settings,
  userId,
  onSaved,
}: {
  settings: Settings;
  userId: string;
  onSaved: () => void;
}) {
  const { isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);
  const client = useQueryClient();
  const [name, setName] = useState(settings.display_name);
  const [url, setUrl] = useState(settings.public_site_url ?? '');
  const [message, setMessage] = useState('');
  const save = useMutation({
    mutationFn: async () => {
      const response = await supabase.rpc('organization_settings_update', {
        p_org: settings.organization_id,
        p_version: settings.version,
        p_patch: {
          display_name: name.trim(),
          public_site_url: url.trim() || null,
        },
      });
      if (response.error) throw response.error;
      return response.data;
    },
    onSuccess: async () => {
      onSaved();
      await client.invalidateQueries({
        queryKey: ['organization', userId, 'settings'],
      });
    },
    onError: (error: { message?: string }) =>
      setMessage(
        error.message?.includes('VERSION_CONFLICT')
          ? label(
              'البيانات اتغيرت من مستخدم آخر. حدّثي البيانات قبل الحفظ.',
              'Another user changed these details. Reload before saving.',
            )
          : label(
              'لم يتم الحفظ. راجعي الاسم والرابط وحاولي مرة أخرى.',
              'Not saved. Check the name and URL, then retry.',
            ),
      ),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    setMessage('');
    save.mutate();
  }

  return (
    <SectionCard
      title={label('بيانات النشاط التجاري', 'Business Details')}
      subtitle={label(
        'بيانات إدارة النشاط. إعدادات الدفع والمنيو الحالية مستقلة عنها.',
        'Business management details. Existing payment and menu settings are managed separately.',
      )}
      icon="building"
      actions={
        <StatusBadge tone="brand">
          {settings.currency} · {settings.timezone}
        </StatusBadge>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
        <Field label={label('اسم الشركة', 'Business name')} required>
          <TextInput
            leadingIcon="building"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={120}
          />
        </Field>
        <Field label={label('رابط الموقع', 'Website URL')}>
          <TextInput
            type="url"
            dir="ltr"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            pattern="https://.*"
            maxLength={500}
          />
        </Field>
        <div className="sm:col-span-2 flex flex-wrap items-center gap-2.5">
          <UIButton
            type="submit"
            tone="primary"
            leadingIcon="check"
            loading={save.isPending}
          >
            {label('حفظ بيانات الشركة', 'Save business details')}
          </UIButton>
          {message && (
            <UIButton
              type="button"
              tone="secondary"
              leadingIcon="refresh"
              onClick={() =>
                client.invalidateQueries({
                  queryKey: ['organization', userId, 'settings'],
                })
              }
            >
              {label('تحديث البيانات', 'Reload details')}
            </UIButton>
          )}
        </div>
        {message && (
          <div className="sm:col-span-2">
            <ErrorBanner message={message} />
          </div>
        )}
      </form>
    </SectionCard>
  );
}
