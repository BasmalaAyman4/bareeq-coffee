import { useState } from 'react';
import { cn } from '@/lib/utils';
import { AppIcon, type AppIconName } from './icon';

export type AppImageProps = {
  src?: string | null;
  alt?: string;
  fallbackIcon?: AppIconName;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'full';
  rounded?: 'lg' | 'xl' | '2xl' | 'full';
  fit?: 'cover' | 'contain';
  className?: string;
};

const SIZE_CLASSES: Record<NonNullable<AppImageProps['size']>, string> = {
  xs: 'size-9',
  sm: 'size-11',
  md: 'size-14',
  lg: 'size-24',
  full: 'size-full',
};

const ROUNDED_CLASSES: Record<
  NonNullable<AppImageProps['rounded']>,
  string
> = {
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

export function AppImage({
  src,
  alt = '',
  fallbackIcon = 'coffee',
  size = 'sm',
  rounded = 'xl',
  fit = 'cover',
  className,
}: AppImageProps) {
  const [failed, setFailed] = useState(false);
  const validSrc = src && !failed ? src : '';

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-solid border-[#EBE3DC] bg-[#F7F1EB] text-[#741F28]/70',
        SIZE_CLASSES[size],
        ROUNDED_CLASSES[rounded],
        className,
      )}
    >
      {validSrc ? (
        <img
          src={validSrc}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          className={cn(
            'size-full',
            fit === 'contain' ? 'object-contain p-1' : 'object-cover',
          )}
        />
      ) : (
        <AppIcon
          name={fallbackIcon}
          size={size === 'lg' ? 28 : size === 'md' ? 22 : 17}
        />
      )}
    </span>
  );
}
