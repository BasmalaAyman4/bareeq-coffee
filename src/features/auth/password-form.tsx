import { useCopy } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { SectionCard } from '@/components/ui/section-card';
import { NoticeBanner } from '@/components/ui/feedback';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import { useState } from 'react';

export function PasswordForm({
  forced = false,
}: {
  founder?: boolean;
  forced?: boolean;
}) {
  const tr = useCopy();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <SectionCard
      title={forced ? tr('Set your new password') : tr('Password settings')}
      icon="shieldCheck"
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (password !== confirm) {
            setMessage('Passwords do not match.');
            return;
          }
          setBusy(true);
          try {
            await api('password', { password, target: 'self' });
            setPassword('');
            setConfirm('');
            await supabase.auth.signOut({ scope: 'local' });
            setMessage('Password changed. Sign in with your new password.');
          } catch (e) {
            setMessage(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={tr('New password')} required>
          <TextInput
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label={tr('Confirm password')} required>
          <TextInput
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <div className="sm:col-span-2">
          <UIButton
            type="submit"
            tone="primary"
            leadingIcon="check"
            disabled={busy}
            loading={busy}
          >
            {tr('Save password')}
          </UIButton>
        </div>
        {message && (
          <div className="sm:col-span-2">
            <NoticeBanner tone="info">{tr(message)}</NoticeBanner>
          </div>
        )}
      </form>
    </SectionCard>
  );
}
