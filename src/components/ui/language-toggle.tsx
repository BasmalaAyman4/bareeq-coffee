import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { UIButton } from './button';

export function LanguageToggle({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { language, toggleLanguage, t } = useI18n();
  return (
    <UIButton
      tone="secondary"
      size={compact ? 'icon' : 'sm'}
      leadingIcon="languages"
      onClick={toggleLanguage}
      aria-label={`Switch language to ${t('language')}`}
      className={cn(compact ? 'size-10' : 'h-10', className)}
    >
      {!compact && (language === 'en' ? 'العربية' : 'English')}
    </UIButton>
  );
}
