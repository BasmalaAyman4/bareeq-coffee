import { cn } from '@/lib/utils';
import { formatQuantity } from '@/lib/number-format';
import { useI18n } from '@/i18n/i18n-provider';
import type { ReactNode } from 'react';
import { AppIcon, IconTile, type AppIconName, type IconTileTone } from './icon';

export type StatCardTone =
  | 'default'
  | 'brand'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

const CARD_TONES: Record<StatCardTone, string> = {
  default: 'border-solid border-[#E7DFD8] bg-white text-[#211613]',
  brand:
    'border-solid border-[#5B1820] bg-[#5F1820] bg-gradient-to-br from-[#741F28] to-[#4B1519] text-white shadow-[0_10px_24px_rgba(75,21,25,0.22)]',
  success: 'border-solid border-[#CFE7D6] bg-[#F5FBF7] text-[#144327]',
  warning: 'border-solid border-[#F4DFBA] bg-[#FFFBF2] text-[#5C3A08]',
  danger: 'border-solid border-[#F4D0D0] bg-[#FFF7F7] text-[#6E1A14]',
  info: 'border-solid border-[#DFD8F6] bg-[#F8F6FE] text-[#35206E]',
};

const ICON_TONE_MAP: Record<StatCardTone, IconTileTone> = {
  default: 'brand',
  brand: 'solid',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
};

export function StatCard({
  label,
  value,
  subtitle,
  icon,
  tone = 'default',
  trend,
  trendPositive,
  active = false,
  onClick,
  rightContent,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  subtitle?: ReactNode;
  icon?: AppIconName;
  tone?: StatCardTone;
  trend?: string;
  trendPositive?: boolean;
  active?: boolean;
  onClick?: () => void;
  rightContent?: ReactNode;
  className?: string;
}) {
  const isHero = tone === 'brand';
  const { language } = useI18n();
  const Comp = onClick ? 'button' : 'article';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'relative flex w-full appearance-none flex-col justify-between gap-2.5 rounded-2xl border border-solid p-4 text-start transition',
        CARD_TONES[tone],
        onClick &&
          'cursor-pointer hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-4 focus:ring-[#741F28]/15',
        active && !isHero && 'ring-2 ring-[#741F28]',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={cn(
              'block text-xs font-semibold',
              isHero ? 'text-white/80' : 'text-[#7A6E68]',
            )}
          >
            {label}
          </span>
        </div>
        {icon && (
          <IconTile
            icon={icon}
            tone={ICON_TONE_MAP[tone]}
            size="sm"
            className={isHero ? 'bg-white/15 text-white' : undefined}
          />
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <strong
          className={cn(
            'block text-xl font-extrabold tracking-tight sm:text-2xl',
            isHero ? 'text-white' : 'text-[#211613]',
          )}
        >
            {typeof value === 'number' ? formatQuantity(value, language) : value}
        </strong>
        {rightContent}
      </div>
      {(trend || subtitle) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {trend && (
            <span
              className={cn(
                'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-bold',
                isHero
                  ? 'bg-white/15 text-white'
                  : trendPositive === false
                    ? 'bg-[#FDECEC] text-[#B42318]'
                    : 'bg-[#EAF6EE] text-[#1B6E3E]',
              )}
            >
              <AppIcon
                name={
                  trendPositive === false ? 'arrowDownRight' : 'arrowUpRight'
                }
                size={12}
              />
              {trend}
            </span>
          )}
          {subtitle && (
            <span
              className={cn(
                'leading-4',
                isHero ? 'text-white/75' : 'text-[#8A7D77]',
              )}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </Comp>
  );
}
