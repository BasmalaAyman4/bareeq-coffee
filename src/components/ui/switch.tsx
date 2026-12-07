import { cn } from '@/lib/utils';

export type SwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  id?: string;
  className?: string;
};

export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  label,
  description,
  id,
  className,
}: SwitchProps) {
  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 appearance-none cursor-pointer items-center rounded-full border-2 border-solid border-transparent transition-colors focus:outline-none focus:ring-4 focus:ring-[#741F28]/15 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-[#741F28]' : 'bg-[#D8CFC8]',
        className,
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block size-5 rounded-full bg-white shadow-sm transition-transform',
          checked
            ? 'translate-x-5 rtl:-translate-x-5'
            : 'translate-x-0',
        )}
      />
    </button>
  );

  if (!label && !description) return control;

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        {label && (
          <span className="block text-sm font-semibold text-[#211613]">
            {label}
          </span>
        )}
        {description && (
          <span className="mt-0.5 block text-xs text-[#7A6E68]">
            {description}
          </span>
        )}
      </div>
      {control}
    </div>
  );
}
