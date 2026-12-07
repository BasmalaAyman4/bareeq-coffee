import { cn } from '@/lib/utils';
import { TextInput, type TextInputProps } from './input';
import { AppIcon } from './icon';

export type SearchInputProps = Omit<TextInputProps, 'leadingIcon'> & {
  onClear?: () => void;
  clearLabel?: string;
};

export function SearchInput({
  value,
  onClear,
  clearLabel = 'Clear search',
  className,
  wrapperClassName,
  ...props
}: SearchInputProps) {
  const hasValue = typeof value === 'string' ? value.length > 0 : !!value;
  return (
    <div className={cn('relative min-w-0 flex-1', wrapperClassName)}>
      <TextInput
        leadingIcon="search"
        value={value}
        className={cn(hasValue && onClear && '!pe-9', className)}
        {...props}
      />
      {hasValue && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={clearLabel}
          className="absolute end-2.5 top-1/2 -translate-y-1/2 appearance-none rounded-lg border-0 bg-transparent p-1 text-[#85756D] transition hover:bg-[#EAE1D9] hover:text-[#741F28]"
        >
          <AppIcon name="x" size={14} />
        </button>
      )}
    </div>
  );
}
