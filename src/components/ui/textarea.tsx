import { cn } from '@/lib/utils';
import type { TextareaHTMLAttributes } from 'react';
import { AppIcon, type AppIconName } from './icon';

export type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  leadingIcon?: AppIconName;
  showCount?: boolean;
};

export function TextArea({
  className = '',
  leadingIcon,
  showCount = false,
  maxLength,
  value,
  defaultValue,
  ...props
}: TextAreaProps) {
  const currentLen =
    typeof value === 'string'
      ? value.length
      : typeof defaultValue === 'string'
        ? defaultValue.length
        : 0;

  return (
    <div className="w-full">
      <div className="relative">
        {leadingIcon && (
          <span className="pointer-events-none absolute start-3.5 top-3.5 text-[#85756D]">
            <AppIcon name={leadingIcon} size={16} />
          </span>
        )}
        <textarea
          value={value}
          defaultValue={defaultValue}
          maxLength={maxLength}
          className={cn(
            '!mb-0 !mt-0 min-h-24 w-full resize-y rounded-xl !border !border-solid !border-[#CFC2B7] !bg-white px-3.5 py-3 text-sm text-[#211613] shadow-[inset_0_1px_2px_rgba(33,22,19,0.03)] outline-none transition placeholder:text-[#968982] hover:!border-[#A89688] focus:!border-[#741F28] focus:ring-4 focus:ring-[#741F28]/10 disabled:cursor-not-allowed disabled:!bg-[#F4EFEA]',
            leadingIcon && '!ps-10',
            className,
          )}
          {...props}
        />
      </div>
      {showCount && maxLength !== undefined && (
        <div className="mt-1.5 text-end text-[11px] font-medium text-[#85756D]">
          <bdi>
            {currentLen} / {maxLength}
          </bdi>
        </div>
      )}
    </div>
  );
}
