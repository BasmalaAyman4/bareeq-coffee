import { cn } from '@/lib/utils';
import { formatQuantity } from '@/lib/number-format';
import { useI18n } from '@/i18n/i18n-provider';
import type { ReactNode } from 'react';
import { AppIcon, type AppIconName } from './icon';

export function FilterBar({
  children,
  pills,
  meta,
  className,
  searchFilters,
}: {
  children: ReactNode;
  pills?: ReactNode;
  meta?: ReactNode;
  className?: string;
  searchFilters?: 2 | 3;
}) {
  return (
    <section
      className={cn(
        'mb-4 grid gap-3 rounded-2xl border border-solid border-[#E7DFD8] bg-white p-3.5 shadow-[0_1px_3px_rgba(33,22,19,0.03)] sm:p-4',
        className,
      )}
    >
      <div
        className={cn(
          searchFilters
            ? 'grid min-w-0 items-center gap-2.5 sm:grid-cols-2 [&>*]:min-w-0'
            : 'flex flex-col gap-2.5 lg:flex-row lg:items-center',
          searchFilters === 2 &&
            'lg:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))_auto]',
          searchFilters === 3 &&
            'lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]',
        )}
      >
        {children}
      </div>
      {pills && (
        <div className="flex flex-wrap items-center gap-2 border-t border-solid border-[#F0EAE4] pt-3">
          {pills}
        </div>
      )}
      {meta && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-solid border-[#F0EAE4] pt-2.5 text-xs text-[#7A6E68]">
          {meta}
        </div>
      )}
    </section>
  );
}

export type FilterPillOption = {
  id: string;
  label: string;
  count?: number;
  icon?: AppIconName;
};

export function FilterPills({
  options,
  value,
  onChange,
  className,
}: {
  options: FilterPillOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const { language } = useI18n();
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-1.5 overflow-x-auto',
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            className={cn(
              'inline-flex h-9 shrink-0 appearance-none cursor-pointer items-center gap-1.5 rounded-full border border-solid px-3.5 text-xs font-semibold transition-all whitespace-nowrap',
              isActive
                ? 'border-[#741F28] bg-[#741F28] text-white shadow-[0_2px_8px_rgba(116,31,40,0.2)]'
                : 'border-[#E7DFD8] bg-[#F8F5F2] text-[#4A3B36] hover:border-[#CBBDB3] hover:bg-[#EFE8E1]',
            )}
          >
            {option.icon && <AppIcon name={option.icon} size={14} />}
            <span>{option.label}</span>
            {typeof option.count === 'number' && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none',
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-white text-[#6D5F59]',
                )}
              >
                {formatQuantity(option.count, language)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
