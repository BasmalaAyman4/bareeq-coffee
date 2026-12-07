import { cn } from '@/lib/utils';
import type { SelectHTMLAttributes } from 'react';
import { AppIcon, type AppIconName } from './icon';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  leadingIcon?: AppIconName;
  wrapperClassName?: string;
};

export function Select({
  className = '',
  wrapperClassName = '',
  leadingIcon,
  children,
  ...props
}: SelectProps) {
  return (
    <div className={cn('relative w-full min-w-0', wrapperClassName)}>
      {leadingIcon && (
        <span className="pointer-events-none absolute start-3.5 top-1/2 z-10 -translate-y-1/2 text-[#85756D]">
          <AppIcon name={leadingIcon} size={16} />
        </span>
      )}
      <select
        className={cn(
          '!mb-0 !mt-0 h-11 w-full appearance-none rounded-xl !border !border-solid !border-[#CFC2B7] !bg-white !py-0 !pe-9 !ps-3.5 text-sm font-medium text-[#211613] shadow-[inset_0_1px_2px_rgba(33,22,19,0.03)] outline-none transition hover:!border-[#A89688] focus:!border-[#741F28] focus:ring-4 focus:ring-[#741F28]/10 disabled:cursor-not-allowed disabled:!bg-[#F4EFEA]',
          leadingIcon && '!ps-10',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <span className="pointer-events-none absolute end-3 top-1/2 z-10 -translate-y-1/2 text-[#85756D]">
        <AppIcon name="chevronDown" size={15} />
      </span>
    </div>
  );
}
