import { cn } from '@/lib/utils';
import {
  useEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import {
  numericAttributes,
  numericValidationMessage,
  validateNumericValue,
  type NumericRule,
} from '@/lib/numeric-input';
import { AppIcon, type AppIconName } from './icon';

export type TextInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'prefix'
> & {
  leadingIcon?: AppIconName;
  trailingIcon?: AppIconName;
  prefix?: ReactNode;
  suffix?: ReactNode;
  wrapperClassName?: string;
  numeric?: NumericRule;
};

export function TextInput({
  className = '',
  wrapperClassName = '',
  leadingIcon,
  trailingIcon,
  prefix,
  suffix,
  numeric,
  ...props
}: TextInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const touched = useRef(false);
  const [validationMessage, setValidationMessage] = useState('');
  const attributes = numeric ? numericAttributes(numeric) : {};
  function validate(input: HTMLInputElement) {
    if (!numeric) return;
    const error = validateNumericValue(input.value, numeric, {
      required: input.required,
      badInput: input.validity.badInput,
      min: input.min || undefined,
      max: input.max || undefined,
    });
    const message = numericValidationMessage(
      error,
      numeric,
      input.ownerDocument.documentElement.lang.startsWith('ar'),
      input.min || undefined,
      input.max || undefined,
    );
    input.setCustomValidity(message);
    if (touched.current) setValidationMessage(message);
  }
  useEffect(() => {
    if (ref.current) validate(ref.current);
  });
  const inputProps = {
    ...props,
    ...attributes,
    ...(props.min != null ? { min: props.min } : {}),
    ref,
    onInput: (e: React.InputEvent<HTMLInputElement>) => {
      touched.current = true;
      validate(e.currentTarget);
      props.onInput?.(e);
    },
    onInvalid: (e: React.FormEvent<HTMLInputElement>) => {
      touched.current = true;
      validate(e.currentTarget);
      props.onInvalid?.(e);
    },
    'aria-invalid': validationMessage ? true : props['aria-invalid'],
  };
  const feedback =
    numeric && validationMessage ? (
      <span role="alert" className="block text-xs font-medium text-[#B42318]">
        {validationMessage}
      </span>
    ) : null;
  const hasAdornment = !!(leadingIcon || trailingIcon || prefix || suffix);
  const dirAlign = props.dir === 'ltr' ? 'rtl:text-right' : '';
  const baseInput =
    '!mb-0 !mt-0 h-11 w-full rounded-xl !border !border-solid !border-[#CFC2B7] !bg-white px-3.5 text-sm text-[#211613] shadow-[inset_0_1px_2px_rgba(33,22,19,0.03)] outline-none transition placeholder:text-[#968982] hover:!border-[#A89688] focus:!border-[#741F28] focus:ring-4 focus:ring-[#741F28]/10 disabled:cursor-not-allowed disabled:!bg-[#F4EFEA]';

  if (!hasAdornment) {
    return (
      <>
        <input className={cn(baseInput, dirAlign, className)} {...inputProps} />
        {feedback}
      </>
    );
  }

  return (
    <>
      <div
        className={cn(
          'group flex h-11 w-full items-stretch overflow-hidden rounded-xl border border-solid border-[#CFC2B7] bg-white shadow-[inset_0_1px_2px_rgba(33,22,19,0.03)] transition hover:border-[#A89688] focus-within:border-[#741F28] focus-within:ring-4 focus-within:ring-[#741F28]/10',
          props.disabled && 'cursor-not-allowed bg-[#F4EFEA] opacity-75',
          wrapperClassName,
        )}
      >
        {prefix && (
          <span className="inline-flex shrink-0 items-center border-e border-solid border-[#DDD2C8] bg-[#F5EFEA] px-3.5 text-xs font-bold text-[#5C4E48]">
            {prefix}
          </span>
        )}
        {leadingIcon && (
          <span className="inline-flex shrink-0 items-center ps-3.5 text-[#85756D] transition-colors group-focus-within:text-[#741F28]">
            <AppIcon name={leadingIcon} size={16} />
          </span>
        )}
        <input
          className={cn(
            '!m-0 h-full min-w-0 flex-1 !border-0 !bg-transparent px-3.5 text-sm text-[#211613] outline-none placeholder:text-[#968982] disabled:cursor-not-allowed',
            leadingIcon && 'ps-2.5',
            trailingIcon && 'pe-2.5',
            dirAlign,
            className,
          )}
          {...inputProps}
        />
        {trailingIcon && (
          <span className="inline-flex shrink-0 items-center pe-3.5 text-[#85756D]">
            <AppIcon name={trailingIcon} size={16} />
          </span>
        )}
        {suffix && (
          <span className="inline-flex shrink-0 items-center border-s border-solid border-[#DDD2C8] bg-[#F5EFEA] px-3.5 text-xs font-bold text-[#5C4E48]">
            {suffix}
          </span>
        )}
      </div>
      {feedback}
    </>
  );
}
