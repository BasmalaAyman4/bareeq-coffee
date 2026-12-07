import { cn } from '@/lib/utils';
import type { InputHTMLAttributes, ReactNode } from 'react';

export type CheckboxProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type'
> & {
  label?: ReactNode;
};

export function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[#2E1E1B] select-none',
        props.disabled && 'cursor-not-allowed opacity-55',
        className,
      )}
    >
      <input
        type="checkbox"
        className="!m-0 size-4 shrink-0 cursor-pointer rounded border-[#CFC4BC] accent-[#741F28]"
        {...props}
      />
      {label && <span>{label}</span>}
    </label>
  );
}
