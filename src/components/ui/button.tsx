import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import * as React from 'react';
import type { ButtonHTMLAttributes } from 'react';

import { cn } from '@/lib/utils';
import { AppIcon, type AppIconName } from './icon';

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-bareeq-gold/45 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-bareeq-burgundy text-bareeq-ivory hover:bg-bareeq-wine',
        destructive:
          'bg-red-700 text-white hover:bg-red-800 focus-visible:ring-red-700/20',
        outline:
          'border border-solid border-bareeq-burgundy/35 bg-transparent text-bareeq-burgundy hover:bg-bareeq-blush/40',
        secondary: 'bg-bareeq-cream text-bareeq-burgundy hover:bg-bareeq-blush',
        ghost: 'text-bareeq-burgundy hover:bg-bareeq-blush/45',
        link: 'text-bareeq-burgundy underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-xs': "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'secondary' | 'outline' | 'soft' | 'quiet' | 'danger';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'icon';
  leadingIcon?: AppIconName;
  trailingIcon?: AppIconName;
  loading?: boolean;
  active?: boolean;
};

export function UIButton({
  className = '',
  tone = 'primary',
  size = 'md',
  leadingIcon,
  trailingIcon,
  loading = false,
  active = false,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  const tones = {
    primary:
      'border border-solid border-[#741F28] bg-[#741F28] text-white shadow-[0_2px_8px_rgba(116,31,40,0.22)] hover:border-[#5B1820] hover:bg-[#5B1820] focus:ring-[#741F28]/20',
    secondary:
      'border border-solid border-[#DDD3CA] bg-white text-[#34231F] shadow-[0_1px_2px_rgba(33,22,19,0.04)] hover:border-[#741F28]/45 hover:bg-[#FAF6F2] hover:text-[#741F28] focus:ring-[#741F28]/12',
    outline:
      'border border-solid border-[#741F28]/35 bg-white text-[#741F28] hover:border-[#741F28] hover:bg-[#F7ECE9]/60 focus:ring-[#741F28]/15',
    soft: 'border border-solid border-[#EEDBD6] bg-[#F7ECE9] text-[#741F28] hover:bg-[#EFE0DC] focus:ring-[#741F28]/15',
    quiet:
      'border border-solid border-transparent bg-transparent text-[#52433D] hover:bg-[#F2ECE6] hover:text-[#741F28] focus:ring-[#741F28]/12',
    danger:
      'border border-solid border-[#B42318] bg-[#B42318] text-white shadow-[0_2px_8px_rgba(180,35,24,0.2)] hover:border-[#912018] hover:bg-[#912018] focus:ring-[#B42318]/20',
  };
  const sizes = {
    xs: 'min-h-8 rounded-lg px-2.5 py-1 text-xs gap-1.5',
    sm: 'min-h-9 rounded-xl px-3.5 py-1.5 text-xs gap-1.5',
    md: 'min-h-10 rounded-xl px-4 py-2 text-sm gap-2',
    lg: 'min-h-11 rounded-xl px-5 py-2.5 text-sm gap-2',
    icon: 'size-9 rounded-xl p-0',
  };
  const iconSize = size === 'xs' ? 14 : size === 'sm' ? 15 : 16;

  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 appearance-none cursor-pointer items-center justify-center font-semibold whitespace-nowrap transition-all active:scale-[0.99] focus:outline-none focus:ring-4 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        tones[tone],
        sizes[size],
        active &&
          tone !== 'primary' &&
          'border-[#741F28] bg-[#741F28] text-white hover:bg-[#5B1820] hover:text-white',
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <span
          className="size-4 animate-spin rounded-full border-2 border-solid border-current border-r-transparent"
          aria-hidden="true"
        />
      ) : (
        leadingIcon && <AppIcon name={leadingIcon} size={iconSize} />
      )}
      {children}
      {!loading && trailingIcon && (
        <AppIcon name={trailingIcon} size={iconSize} />
      )}
    </button>
  );
}
