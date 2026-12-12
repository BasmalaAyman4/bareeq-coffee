import { Minus, Plus } from 'lucide-react';
import { UIButton } from '@/components/ui/button';
import { useI18n } from '@/i18n/i18n-provider';
import { formatQuantity } from '@/lib/number-format';

export function CounterQuantityStepper({
  name,
  quantity,
  onChange,
  locked,
  canIncrease = true,
  compact = false,
}: {
  name: string;
  quantity: number;
  onChange: (quantity: number) => void;
  locked: boolean;
  canIncrease?: boolean;
  compact?: boolean;
}) {
  const { isArabic, language } = useI18n();
  const controlClass = compact
    ? 'relative !size-11 !rounded-lg !border-0 !bg-transparent !text-bareeq-burgundy !shadow-none before:pointer-events-none before:absolute before:inset-1.5 before:rounded-lg before:bg-bareeq-blush/40 [&>svg]:relative'
    : '!size-11 !border-0 !bg-transparent !text-bareeq-burgundy !shadow-none motion-safe:active:scale-95 group';
  const cartControlFace =
    'grid size-8 place-items-center rounded-lg border border-solid border-bareeq-burgundy/20 bg-bareeq-ivory group-hover:bg-bareeq-blush/35';
  return (
    <div
      className={
        compact
          ? `flex items-center ${canIncrease ? 'w-full justify-between' : ''}`
          : 'grid grid-cols-[2.75rem_minmax(1.25rem,auto)_2.75rem] items-center'
      }
      role="group"
      aria-label={name}
    >
      <UIButton
        tone="outline"
        size="icon"
        className={controlClass}
        disabled={locked}
        aria-label={isArabic ? `قلل كمية ${name}` : `Decrease ${name}`}
        onClick={() => onChange(quantity - 1)}
      >
        {compact ? (
          <Minus size={13} aria-hidden />
        ) : (
          <span className={cartControlFace}>
            <Minus size={14} aria-hidden />
          </span>
        )}
      </UIButton>
      <output
        aria-live="polite"
        className="text-center text-sm font-semibold tabular-nums"
      >
        {formatQuantity(quantity, language)}
      </output>
      {(!compact || canIncrease) && (
        <UIButton
          size="icon"
          className={controlClass}
          disabled={locked || !canIncrease || quantity >= 99}
          aria-label={isArabic ? `زوّد كمية ${name}` : `Increase ${name}`}
          onClick={() => onChange(quantity + 1)}
        >
          {compact ? (
            <Plus size={13} aria-hidden />
          ) : (
            <span className={cartControlFace}>
              <Plus size={14} aria-hidden />
            </span>
          )}
        </UIButton>
      )}
    </div>
  );
}
