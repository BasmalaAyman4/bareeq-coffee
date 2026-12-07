import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { AppIcon, type AppIconName } from './icon';

export type FieldProps = {
  label?: ReactNode;
  labelIcon?: AppIconName;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  dir?: 'ltr' | 'rtl';
};

export function Field({
  label,
  labelIcon,
  required,
  hint,
  error,
  children,
  className = '',
  dir,
}: FieldProps) {
  return (
    <label
      className={cn(
        'flex min-w-0 flex-col gap-1.5 text-xs font-bold text-[#3D2E29]',
        className,
      )}
      dir={dir}
    >
      {label && (
        <span className="inline-flex items-center gap-1.5">
          {labelIcon && (
            <AppIcon
              name={labelIcon}
              size={14}
              className="text-[#741F28]"
            />
          )}
          <span>{label}</span>
          {required && (
            <span className="text-[#B42318]" aria-hidden="true">
              *
            </span>
          )}
        </span>
      )}
      {children}
      {error ? (
        <span className="text-xs font-medium text-[#B42318]" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="text-xs font-normal leading-5 text-[#7A6E68]">
          {hint}
        </span>
      ) : null}
    </label>
  );
}
