import { cn } from '@/lib/utils';
import { formatQuantity, formatPercentage } from '@/lib/number-format';
import { useI18n } from '@/i18n/i18n-provider';

export type AreaPoint = {
  label: string;
  value: number;
  formattedValue?: string;
};

export function AreaLineChart({
  data,
  height = 170,
  emptyLabel = 'No data yet',
}: {
  data: AreaPoint[];
  height?: number;
  emptyLabel?: string;
}) {
  const { language } = useI18n();
  if (!data.length) {
    return (
      <div
        className="grid place-items-center text-xs text-[#8A7D77]"
        style={{ height }}
      >
        {emptyLabel}
      </div>
    );
  }

  const width = 420;
  const padX = 24;
  const padTop = 26;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  const coords = data.map((d, idx) => {
    const x =
      data.length === 1 ? width / 2 : padX + (idx / (data.length - 1)) * innerW;
    const y = padTop + innerH - (d.value / maxVal) * innerH;
    return { ...d, x, y };
  });

  const linePath = coords
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;

  const peak = coords.reduce(
    (best, p) => (p.value > best.value ? p : best),
    coords[0],
  );

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label="Trend chart"
      >
        <defs>
          <linearGradient id="bareeqAreaGrad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#741F28" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#741F28" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((t) => {
          const y = padTop + innerH * (1 - t);
          return (
            <line
              key={t}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="#EFE9E3"
              strokeDasharray="3 3"
            />
          );
        })}

        <path d={areaPath} fill="url(#bareeqAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="#741F28"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map((p, idx) => (
          <g key={idx}>
            <circle
              cx={p.x}
              cy={p.y}
              r={p === peak ? 4.5 : 3}
              fill={p === peak ? '#741F28' : '#FFFFFF'}
              stroke="#741F28"
              strokeWidth="2"
            />
            <text
              x={p.x}
              y={height - 6}
              textAnchor="middle"
              fontSize="10"
              fill="#8A7D77"
            >
              {p.label}
            </text>
          </g>
        ))}

        {peak && peak.value > 0 && (
          <g
            transform={`translate(${Math.min(Math.max(peak.x, 56), width - 56)}, ${Math.max(peak.y - 16, 12)})`}
          >
            <rect
              x="-38"
              y="-11"
              width="76"
              height="18"
              rx="9"
              fill="#4B1519"
            />
            <text
              x="0"
              y="1.5"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="700"
              fill="#FFFFFF"
            >
              {peak.formattedValue ?? formatQuantity(peak.value, language)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

export type DonutSegment = {
  label: string;
  value: number;
  color: string;
};

export function DonutChart({
  segments,
  centerValue,
  centerLabel,
  size = 128,
}: {
  segments: DonutSegment[];
  centerValue: string | number;
  centerLabel?: string;
  size?: number;
}) {
  const { language } = useI18n();
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const stroke = 16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center justify-center gap-5">
      <div
        className="relative inline-flex shrink-0 items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#F2ECE7"
            strokeWidth={stroke}
          />
          {total > 0 &&
            segments.map((seg, idx) => {
              const frac = Math.max(0, seg.value) / total;
              const dash = frac * c;
              const dashOffset = -offset;
              offset += dash;
              return (
                <circle
                  key={idx}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={dashOffset}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <strong className="text-lg font-extrabold leading-none text-[#211613]">
            {typeof centerValue === 'number'
              ? formatQuantity(centerValue, language)
              : centerValue}
          </strong>
          {centerLabel && (
            <span className="mt-0.5 text-[10px] font-medium text-[#7A6E68]">
              {centerLabel}
            </span>
          )}
        </div>
      </div>

      <div className="grid min-w-32 gap-2">
        {segments.map((seg, idx) => {
          const pct = total > 0 ? (seg.value / total) * 100 : 0;
          return (
            <div
              key={idx}
              className="flex items-center justify-between gap-4 text-xs"
            >
              <span className="inline-flex items-center gap-2 font-medium text-[#3D2E29]">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                {seg.label}
              </span>
              <span className="font-bold text-[#211613]">
                {formatQuantity(seg.value, language)}{' '}
                <span className="font-normal text-[#8A7D77]">
                  ({formatPercentage(pct, language)})
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ProgressBar({
  percent,
  tone = 'success',
  showLabel = true,
  className,
}: {
  percent: number;
  tone?: 'success' | 'brand' | 'warning';
  showLabel?: boolean;
  className?: string;
}) {
  const { language } = useI18n();
  const clamped = Math.max(0, Math.min(100, percent));
  const fill =
    tone === 'brand'
      ? 'bg-[#741F28]'
      : tone === 'warning'
        ? 'bg-[#D97706]'
        : 'bg-[#2E8555]';
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-[#EFE9E3]">
        <div
          className={cn('h-full rounded-full transition-all', fill)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className="w-9 text-end text-xs font-bold text-[#3D2E29]">
          {formatPercentage(clamped, language)}
        </span>
      )}
    </div>
  );
}

export function ProgressRing({
  percent,
  size = 76,
}: {
  percent: number;
  size?: number;
}) {
  const { language } = useI18n();
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#EFE9E3"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#2E8555"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="absolute text-sm font-extrabold text-[#211613]">
        {formatPercentage(clamped, language)}
      </span>
    </div>
  );
}
