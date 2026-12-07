import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useRef } from 'react';
import { AppIcon } from './icon';
import { UIButton } from './button';

export type ImageUploadProps = {
  accept?: string;
  disabled?: boolean;
  file?: File | null;
  maxBytes?: number;
  onChange: (file: File | null) => void;
  onRemove?: () => void;
  onInvalid?: (message: string) => void;
  previewUrl?: string;
  title?: string;
  hint?: string;
  compact?: boolean;
};

export function ImageUpload({
  accept = 'image/jpeg,image/png,image/webp',
  disabled,
  file,
  maxBytes = 2 * 1024 * 1024,
  onChange,
  onRemove,
  onInvalid,
  previewUrl = '',
  title = 'Choose an image or drop it here',
  hint = 'JPG, PNG or WebP',
  compact = false,
}: ImageUploadProps) {
  const tr = useCopy();
  const { isArabic } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedPreview = useMemo(
    () => (file ? URL.createObjectURL(file) : ''),
    [file],
  );
  const preview = selectedPreview || previewUrl;
  useEffect(
    () => () => {
      if (selectedPreview) URL.revokeObjectURL(selectedPreview);
    },
    [selectedPreview],
  );

  const acceptFile = (candidate?: File) => {
    if (disabled || !candidate) return;
    if (candidate.size > maxBytes) {
      const mb = Math.round(maxBytes / 1024 / 1024);
      onInvalid?.(
        isArabic
          ? `اختر صورة بحد أقصى ${mb} ميجابايت.`
          : `Choose an image up to ${mb} MB.`,
      );
      return;
    }
    if (!accept.split(',').includes(candidate.type)) {
      onInvalid?.(
        isArabic
          ? 'اختر صورة بصيغة JPG أو PNG أو WebP.'
          : 'Choose a JPG, PNG, or WebP image.',
      );
      return;
    }
    onChange(candidate);
  };

  const fileInput = (
    <input
      ref={inputRef}
      className="sr-only"
      type="file"
      accept={accept}
      disabled={disabled}
      onChange={(event) => {
        acceptFile(event.target.files?.[0]);
        event.target.value = '';
      }}
    />
  );

  if (preview) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-solid border-[#E5DDD6] bg-[#FAF7F4]">
        {fileInput}
        <img
          className={cn(
            'w-full object-cover',
            compact ? 'h-40' : 'h-52',
          )}
          src={preview}
          alt={tr('Selected upload preview')}
        />
        <div className="absolute end-3 top-3 flex items-center gap-1.5">
          <UIButton
            size="icon"
            tone="secondary"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            aria-label={tr('Replace product image')}
            title={tr('Replace product image')}
            className="size-8 rounded-xl shadow-sm"
          >
            <AppIcon name="edit" size={14} />
          </UIButton>
          {onRemove && (
            <UIButton
              size="icon"
              tone="secondary"
              disabled={disabled}
              onClick={onRemove}
              aria-label={isArabic ? 'حذف الصورة' : 'Remove image'}
              title={isArabic ? 'حذف الصورة' : 'Remove image'}
              className="size-8 rounded-xl text-[#B42318] shadow-sm hover:bg-[#FDECEC]"
            >
              <AppIcon name="trash" size={14} />
            </UIButton>
          )}
        </div>
      </div>
    );
  }

  return (
    <label
      className={cn(
        'group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-[#DFD3CA] bg-[#FAF7F4]/70 p-6 text-center transition hover:border-[#741F28] hover:bg-[#F7ECE9]/35',
        compact ? 'min-h-36' : 'min-h-48',
        disabled && 'pointer-events-none cursor-not-allowed opacity-50',
      )}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        acceptFile(event.dataTransfer.files[0]);
      }}
    >
      {fileInput}
      <span className="mb-3 inline-flex size-11 items-center justify-center rounded-xl bg-[#F7ECE9] text-[#741F28] transition group-hover:scale-105">
        <AppIcon name="imagePlus" size={22} />
      </span>
      <strong className="text-sm font-bold text-[#2E1E1B]">{tr(title)}</strong>
      <small className="mt-1 text-xs font-normal text-[#7A6E68]">
        {isArabic
          ? 'اسحب وأفلت الصورة هنا، أو اضغط للاستعراض'
          : 'Drag & drop an image here, or click to browse'}
      </small>
      <em className="mt-3 rounded-lg border border-solid border-[#E5DDD6] bg-white px-3 py-1 text-[11px] font-semibold not-italic text-[#6E605A]">
        {tr(hint)} · {isArabic ? 'بحد أقصى' : 'Up to'}{' '}
        {Math.round(maxBytes / 1024 / 1024)} MB
      </em>
    </label>
  );
}
