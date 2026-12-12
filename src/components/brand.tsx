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

export function BrandMobileWordmark() {
  return (
    <span className="brand-wordmark-mobile" aria-hidden="true">
      <svg
        viewBox="0 0 132 62"
        className="h-[46px] w-auto overflow-visible"
        fill="none"
      >
        <text
          x="66"
          y="29"
          textAnchor="middle"
          fill="#741f28"
          fontFamily="var(--font-ui)"
          fontSize="30"
          fontWeight="700"
          letterSpacing="-1.2"
        >
          bareeq
        </text>
        <path
          d="M111 4.5 112.4 7.8 115.7 9.2 112.4 10.6 111 13.9 109.6 10.6 106.3 9.2 109.6 7.8Z"
          fill="#741f28"
        />
        <path
          d="M119.5 6.5 120.4 8.6 122.5 9.5 120.4 10.4 119.5 12.5 118.6 10.4 116.5 9.5 118.6 8.6Z"
          fill="#741f28"
        />
        <text
          x="66"
          y="54"
          textAnchor="middle"
          fill="#741f28"
          fontFamily="var(--font-ui)"
          fontSize="22"
          fontWeight="600"
        >
          بريق
        </text>
      </svg>
    </span>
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
