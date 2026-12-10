export const preparationStatuses = [
  'preparing',
  'ready',
  'collected',
  'cancelled',
] as const;
export type PreparationStatus = (typeof preparationStatuses)[number];

export function preparationLabel(status: PreparationStatus, arabic: boolean) {
  const labels = {
    preparing: ['Preparing', 'قيد التحضير'],
    ready: ['Ready for pickup', 'جاهز للاستلام'],
    collected: ['Collected', 'تم التسليم'],
    cancelled: ['Cancelled', 'ملغي'],
  };
  return labels[status][arabic ? 1 : 0];
}

export const preparationTone = {
  preparing: 'brand',
  ready: 'success',
  collected: 'neutral',
  cancelled: 'danger',
} as const;
