import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { AppIcon, type AppIconName } from './icon';

export type StatusTone =
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger'
  | 'brand'
  | 'info';

export function StatusBadge({
  children,
  tone = 'neutral',
  dot = false,
  icon,
  className,
}: {
  children: ReactNode;
  tone?: StatusTone;
  dot?: boolean;
  icon?: AppIconName;
  className?: string;
}) {
  const tones: Record<StatusTone, string> = {
    neutral: 'bg-[#F2ECE7] text-[#5C4F4A]',
    success: 'bg-[#EAF6EE] text-[#1B6E3E]',
    warning: 'bg-[#FEF5E4] text-[#9A6012]',
    danger: 'bg-[#FDECEC] text-[#B42318]',
    brand: 'bg-[#F7ECE9] text-[#741F28]',
    info: 'bg-[#EEF2FF] text-[#3730A3]',
  };
  const dotColors: Record<StatusTone, string> = {
    neutral: 'bg-[#7A6E68]',
    success: 'bg-[#16A34A]',
    warning: 'bg-[#D97706]',
    danger: 'bg-[#DC2626]',
    brand: 'bg-[#741F28]',
    info: 'bg-[#4F46E5]',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {dot && (
        <span
          className={cn('size-1.5 shrink-0 rounded-full', dotColors[tone])}
          aria-hidden="true"
        />
      )}
      {icon && <AppIcon name={icon} size={13} />}
      {children}
    </span>
  );
}
