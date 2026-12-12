import { useI18n } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { ErrorBanner, LoadingState } from '@/components/ui/feedback';
import { TablePagination } from '@/components/ui/table';
import type { StatusTone } from '@/components/ui/status-badge';
import type { ReactNode } from 'react';

export function useInventoryLabels() {
  const { isArabic, language } = useI18n();
  return {
    isArabic,
    language,
    label: (ar: string, en: string) => (isArabic ? ar : en),
  };
}

export function InventoryError({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  const { label } = useInventoryLabels();
  if (!error) return null;
  const message =
    typeof error === 'object' && error && 'message' in error
      ? String(error.message)
      : String(error);
  const code =
    typeof error === 'object' && error && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const combined = `${code} ${message}`.toUpperCase();
  const codes: [string, string, string][] = [
    [
      'PGRST202',
      'هذا القسم غير مفعّل في قاعدة البيانات الحالية بعد (تحديثات إدارة الوصفات والجرد والمصروفات لم تُرفع بعد على السيرفر).',
      'This module is not deployed on the database yet (management migrations are not applied).',
    ],
    [
      '42883',
      'هذا القسم غير مفعّل في قاعدة البيانات الحالية بعد (تحديثات إدارة الوصفات والجرد والمصروفات لم تُرفع بعد على السيرفر).',
      'This module is not deployed on the database yet (management migrations are not applied).',
    ],
    [
      'FEATURE_DISABLED',
      'هذه الميزة غير مفعّلة لهذا النشاط التجاري حاليًا.',
      'This feature is currently disabled for this organization.',
    ],
    [
      'INSUFFICIENT_STOCK',
      'الرصيد المتاح لا يكفي لهذه العملية.',
      'Insufficient available stock.',
    ],
    [
      'VERSION_CONFLICT',
      'البيانات اتغيرت. حدّثي الصفحة وافتحي السجل مرة أخرى.',
      'This record changed. Reload and open it again.',
    ],
    [
      'STOCK_CHANGED',
      'تغير رصيد المخزون. أغلق النافذة وأعد فتحها بعد التحديث.',
      'Stock or valuation changed. Refresh and reopen the form.',
    ],
    [
      'INVALID_RECEIVED_QUANTITY',
      'الكمية المستلمة لازم تكون أكبر من صفر ولا تتجاوز المتبقي.',
      'Received quantity must be positive and cannot exceed the outstanding quantity.',
    ],
    [
      'INVALID_RETURN_QUANTITY',
      'كمية المرتجع تتجاوز المتاح من هذا الاستلام.',
      'Return quantity exceeds this receipt’s remaining quantity.',
    ],
    [
      'INCOMPATIBLE_UNIT',
      'وحدة الشراء غير متوافقة مع وحدة الصنف.',
      'Purchase and item units are incompatible.',
    ],
    [
      'WHOLE_PIECES_REQUIRED',
      'هذا الصنف وحدته "قطعة" ويجب إدخال رقم صحيح بدون كسور.',
      'This item uses pieces; please enter a whole number without decimals.',
    ],
    [
      'FORBIDDEN',
      'ليس لديك صلاحية لهذه العملية أو انتهت الجلسة.',
      'You do not have permission, or your session expired.',
    ],
    [
      'OPENING_STOCK',
      'لهذا الصنف حركات سابقة. استخدمي تسوية مسجلة بدل الرصيد الافتتاحي.',
      'This item already has movements. Use an audited adjustment.',
    ],
    [
      'VENDOR_ITEM_REQUIRED',
      'اربطي الصنف بالمورد قبل إنشاء أمر الشراء.',
      'Associate the item with this vendor first.',
    ],
    [
      'duplicate key',
      'الكود أو الصنف مكرر. راجعي البيانات.',
      'Duplicate SKU or item. Check the entries.',
    ],
    [
      'INVALID_TRANSITION',
      'حالة السجل اتغيرت. حدّثي البيانات.',
      'The record state changed. Reload the data.',
    ],
    [
      'INVALID_ITEMS',
      'أضيفي صنفًا واحدًا على الأقل لإتمام العملية.',
      'Please add at least one item.',
    ],
    [
      'NO_STOCK_ITEMS',
      'لا توجد أصناف مخزون نشطة لبدء الجرد. أضيفي أصناف المخزون أولًا.',
      'No active stock items found to start a count. Add stock items first.',
    ],
    [
      'COUNT_INCOMPLETE',
      'يجب قياس وحفظ الكمية الفعلية لجميع الأصناف قبل الإرسال للاعتماد.',
      'Measure and save all items before submitting for approval.',
    ],
    [
      'RECIPE_INCOMPLETE',
      'أضيفي مكوّنًا واحدًا على الأقل للوصفة أو ألغي تتبع المخزون.',
      'Add at least one ingredient to the recipe, or disable stock tracking.',
    ],
    [
      'DUPLICATE_INGREDIENT',
      'لا يمكن تكرار نفس المكوّن مرتين في نفس الوصفة.',
      'Cannot add the same ingredient twice in the same recipe.',
    ],
    [
      'REASON_REQUIRED',
      'يجب كتابة سبب لا يقل عن 3 أحرف.',
      'Please enter a reason of at least 3 characters.',
    ],
    [
      'INVALID_QUANTITY',
      'الكمية المدخلة غير صالحة.',
      'The entered quantity is invalid.',
    ],
    [
      'INVALID_NUMBER',
      'القيمة الرقمية غير صالحة.',
      'Please enter a valid number.',
    ],
    [
      'INVALID_COST',
      'التكلفة المدخلة غير صالحة.',
      'The entered cost is invalid.',
    ],
  ];
  const match = codes.find(([c]) => combined.includes(c));
  return (
    <ErrorBanner
      message={
        match
          ? label(match[1], match[2])
          : label(
              `تعذر تنفيذ العملية (${message || 'خطأ غير معروف'}). تأكدي من القيم والاتصال ثم حاولي مرة أخرى.`,
              `Operation failed (${message || 'unknown error'}). Check the values and connection, then try again.`,
            )
      }
      onRetry={retry}
      retryLabel={label('إعادة المحاولة', 'Retry')}
    />
  );
}

export function InventoryPager({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total <= 0) return null;
  return (
    <TablePagination page={page} total={total} pageSize={20} onPage={onPage} />
  );
}

export function InventoryLoading() {
  const { label } = useInventoryLabels();
  return (
    <LoadingState label={label('جاري تحميل البيانات…', 'Loading records…')} />
  );
}

export function FormActions({
  busy,
  disabled,
  onCancel,
  cancelLabel,
  children,
}: {
  busy: boolean;
  disabled?: boolean;
  onCancel?: () => void;
  cancelLabel?: string;
  children?: ReactNode;
}) {
  const { label } = useInventoryLabels();
  return (
    <div className="inventory-form-actions flex flex-wrap items-center justify-end gap-2.5 pt-2">
      {onCancel && (
        <UIButton type="button" tone="secondary" onClick={onCancel}>
          {cancelLabel || label('إلغاء', 'Cancel')}
        </UIButton>
      )}
      <UIButton
        type="submit"
        tone="primary"
        leadingIcon="check"
        loading={busy}
        disabled={disabled}
      >
        {busy
          ? label('جارٍ الحفظ…', 'Saving…')
          : children || label('حفظ', 'Save')}
      </UIButton>
    </div>
  );
}

export function statusLabel(status: string, ar: boolean) {
  return ar
    ? ({
        draft: 'مسودة',
        ordered: 'تم الطلب',
        partially_received: 'مستلمة جزئيًا',
        received: 'مستلمة',
        cancelled: 'ملغاة',
        opening: 'رصيد افتتاحي',
        purchase_receipt: 'استلام مشتريات',
        purchase_return: 'مرتجع مورد',
        order_consumption: 'استهلاك الطلبات',
        waste: 'هالك',
        adjustment: 'تسوية جرد',
      }[status] ?? status)
    : ({
        draft: 'Draft',
        ordered: 'Ordered',
        partially_received: 'Partially Received',
        received: 'Received',
        cancelled: 'Cancelled',
        opening: 'Opening Stock',
        purchase_receipt: 'Purchase Receipt',
        purchase_return: 'Purchase Return',
        order_consumption: 'Order Consumption',
        waste: 'Wastage',
        adjustment: 'Adjustment',
      }[status] ?? status.replaceAll('_', ' '));
}

export function statusBadgeTone(status: string): StatusTone {
  switch (status) {
    case 'received':
    case 'approved':
    case 'opening':
    case 'purchase_receipt':
      return 'success';
    case 'partially_received':
    case 'ordered':
    case 'pending':
    case 'in_progress':
    case 'adjustment':
      return 'warning';
    case 'cancelled':
    case 'waste':
    case 'purchase_return':
    case 'order_consumption':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function exportCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv =
    '\uFEFF' +
    [
      headers.map(escape).join(','),
      ...rows.map((r) => r.map(escape).join(',')),
    ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
