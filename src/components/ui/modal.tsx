import { useCopy } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { UIButton } from './button';

export type DialogProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  dismissible?: boolean;
  closeOnBackdrop?: boolean;
  size?: 'md' | 'lg' | 'xl';
  placement?: 'center' | 'sheet';
  direction?: 'ltr' | 'rtl';
};

const DIALOG_SIZES = {
  md: 'max-w-xl',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};
let openDialogs = 0;
let previousBodyOverflow = '';

export function Dialog({
  open,
  title,
  subtitle,
  children,
  onClose,
  footer,
  dismissible = true,
  closeOnBackdrop = true,
  size = 'lg',
  placement = 'center',
  direction,
}: DialogProps) {
  const tr = useCopy();
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    if (openDialogs++ === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    return () => {
      if (--openDialogs === 0)
        document.body.style.overflow = previousBodyOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dismissible) onClose();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open, onClose, dismissible]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir={direction}
      className={cn(
        'founder-ui fixed inset-0 z-[100] grid justify-items-center bg-[#211613]/50 backdrop-blur-xs',
        placement === 'sheet' ? 'items-end sm:px-5' : 'items-center p-3 sm:p-5',
      )}
      onMouseDown={dismissible && closeOnBackdrop ? onClose : undefined}
    >
      <section
        className={cn(
          'flex max-h-[min(90dvh,54rem)] min-h-0 w-full flex-col overflow-hidden rounded-3xl border border-solid border-[#E7DFD8] bg-white shadow-2xl',
          DIALOG_SIZES[size],
          placement === 'sheet' &&
            'rounded-b-none pb-[env(safe-area-inset-bottom)]',
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-solid border-[#EFE9E3] bg-[#FAF8F6] px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2
              className="m-0 text-lg font-bold text-[#4B1519] sm:text-xl"
              id={titleId}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 text-xs text-[#7A6E68]">{subtitle}</p>
            )}
          </div>
          {dismissible && (
            <UIButton
              tone="quiet"
              size="icon"
              leadingIcon="x"
              className="size-9 rounded-full"
              onClick={onClose}
              aria-label={tr('Close dialog')}
            />
          )}
        </header>
        <div className="dialog-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          {children}
        </div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t border-solid border-[#EFE9E3] bg-[#FAF8F6] px-4 py-3 sm:px-6 sm:py-4">
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  );
}
