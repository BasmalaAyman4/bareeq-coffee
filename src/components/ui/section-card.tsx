import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { IconTile, type AppIconName, type IconTileTone } from './icon';

export function SectionCard({
  title,
  subtitle,
  icon,
  iconTone = 'brand',
  actions,
  children,
  footer,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: AppIconName;
  iconTone?: IconTileTone;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-2xl border border-solid border-[#E7DFD8] bg-white shadow-[0_1px_3px_rgba(33,22,19,0.03)]',
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-solid border-[#EFE9E3] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <IconTile icon={icon} tone={iconTone} size="sm" />}
            <div className="min-w-0">
              {title && (
                <h2 className="!m-0 text-sm font-bold text-[#4B1519] sm:text-base">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="!mt-0.5 text-xs text-[#7A6E68]">{subtitle}</p>
              )}
            </div>
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>
      )}
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
      {footer && (
        <div className="border-t border-solid border-[#EFE9E3] bg-[#FAF8F6] px-4 py-3 sm:px-5">
          {footer}
        </div>
      )}
    </section>
  );
}
