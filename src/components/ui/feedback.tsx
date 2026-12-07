import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { UIButton } from './button';
import { AppIcon, IconTile, type AppIconName } from './icon';

export function LoadingState({
  label = 'Loading…',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-2xl border border-solid border-[#E7DFD8] bg-white px-6 py-12 text-center',
        className,
      )}
    >
      <span
        className="size-8 animate-spin rounded-full border-[3px] border-solid border-[#741F28]/20 border-t-[#741F28]"
        aria-hidden="true"
      />
      <p className="!m-0 text-sm font-medium text-[#7A6E68]">{label}</p>
    </div>
  );
}

export function EmptyState({
  icon = 'package',
  title,
  description,
  action,
  className,
}: {
  icon?: AppIconName;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[#DFD3CA] bg-white px-6 py-12 text-center',
        className,
      )}
    >
      <IconTile icon={icon} tone="brand" size="lg" />
      <strong className="text-base font-bold text-[#2E1E1B]">{title}</strong>
      {description && (
        <p className="!m-0 max-w-md text-xs leading-relaxed text-[#7A6E68]">
          {description}
        </p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  retryLabel = 'Retry',
  className,
}: {
  message: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-solid border-[#F4D0D0] bg-[#FFF5F5] px-4 py-3 text-sm text-[#912018]',
        className,
      )}
    >
      <span className="inline-flex items-center gap-2 font-medium">
        <AppIcon name="alertTriangle" size={16} />
        <span>{message}</span>
      </span>
      {onRetry && (
        <UIButton
          size="xs"
          tone="secondary"
          leadingIcon="refresh"
          onClick={onRetry}
        >
          {retryLabel}
        </UIButton>
      )}
    </div>
  );
}

export function NoticeBanner({
  tone = 'info',
  icon,
  title,
  children,
  action,
  className,
}: {
  tone?: 'info' | 'warning' | 'success' | 'brand';
  icon?: AppIconName;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const styles = {
    info: 'border-[#E5DDD6] bg-[#FAF6F2] text-[#4A3B36]',
    warning: 'border-[#F4DFBA] bg-[#FFFBF2] text-[#7A4B0B]',
    success: 'border-[#CFE7D6] bg-[#F5FBF7] text-[#1B6E3E]',
    brand: 'border-[#E8D3CD] bg-[#F7ECE9]/65 text-[#4B1519]',
  };
  const defaultIcon: Record<typeof tone, AppIconName> = {
    info: 'info',
    warning: 'alertTriangle',
    success: 'checkCircle',
    brand: 'sparkles',
  };

  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-solid px-4 py-3.5 text-xs leading-relaxed',
        styles[tone],
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AppIcon
          name={icon ?? defaultIcon[tone]}
          size={16}
          className="mt-0.5 shrink-0"
        />
        <div className="min-w-0">
          {title && <strong className="mb-1 block text-xs">{title}</strong>}
          <div>{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
