import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { AppIcon, IconTile, type AppIconName } from './icon';
import { useI18n } from '@/i18n/i18n-provider';

export type BreadcrumbItem = {
  label: string;
  onClick?: () => void;
};

export function PageHeader({
  title,
  subtitle,
  icon,
  breadcrumbs,
  actions,
  backAction,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: AppIconName;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
  backAction?: () => void;
  className?: string;
}) {
  const { isArabic } = useI18n();
  return (
    <header className={cn('mb-5 grid gap-3', className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#7A6E68]"
        >
          <AppIcon name="home" size={13} className="text-[#8A7D77]" />
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <span key={idx} className="inline-flex items-center gap-1.5">
                <AppIcon
                  name={isArabic ? 'chevronLeft' : 'chevronRight'}
                  size={12}
                  className="text-[#B5A9A1]"
                />
                {crumb.onClick && !isLast ? (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className="cursor-pointer bg-transparent p-0 text-xs font-medium text-[#7A6E68] transition hover:text-[#741F28]"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span
                    className={cn(
                      isLast && 'font-bold text-[#741F28]',
                    )}
                  >
                    {crumb.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {backAction && (
            <button
              type="button"
              onClick={backAction}
              aria-label={isArabic ? 'رجوع' : 'Back'}
              className="mt-0.5 inline-flex size-9 shrink-0 appearance-none cursor-pointer items-center justify-center rounded-xl border border-solid border-[#E5DDD6] bg-white text-[#4B1519] transition hover:border-[#741F28]/40 hover:bg-[#FAF7F4]"
            >
              <AppIcon
                name={isArabic ? 'arrowRight' : 'arrowLeft'}
                size={16}
              />
            </button>
          )}
          {icon && <IconTile icon={icon} tone="brand" size="md" />}
          <div className="min-w-0">
            <h1 className="!m-0 text-xl font-extrabold tracking-tight text-[#4B1519] sm:text-2xl">
              {title}
            </h1>
            {subtitle && (
              <p className="!mt-1 text-xs leading-relaxed text-[#7A6E68] sm:text-sm">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
