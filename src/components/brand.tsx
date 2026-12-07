import { useCopy } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

export function Brand() {
  const tr = useCopy();

  return (
    <img
      className="brand-logo"
      src="/assets/bareeq-logo.png"
      alt={tr('Bareeq — بريق')}
      width="591"
      height="591"
    />
  );
}

export function BrandWordmark({
  name = 'bareeq',
  subtitle,
  className,
}: {
  name?: string;
  subtitle?: string;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="inline-flex items-start gap-0.5 text-2xl font-extrabold tracking-tight text-[#4B1519]">
        <span>{name}</span>
        <span
          className="mt-0.5 text-xs leading-none text-[#741F28]"
          aria-hidden="true"
        >
          ✦
        </span>
      </div>
      {subtitle && (
        <p className="m-0 mt-0.5 text-xs font-medium text-[#7A6E68]">
          {subtitle}
        </p>
      )}
    </div>
  );
}

export function BrandAvatar({
  size = 'md',
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const tr = useCopy();
  const sizes = {
    sm: 'size-8',
    md: 'size-10',
    lg: 'size-12',
  };
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#741F28]/15 bg-[#741F28] shadow-sm',
        sizes[size],
        className,
      )}
    >
      <img
        src="/assets/bareeq-logo.png"
        alt={tr('Bareeq — بريق')}
        className="size-full object-cover"
      />
    </span>
  );
}
