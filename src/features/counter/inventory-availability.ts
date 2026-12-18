import { supabase } from '@/lib/supabase';
import { formatQuantity } from '@/lib/number-format';
import type { CounterLine } from './model';

export type Shortage = {
  item_id: string;
  name: string;
  name_ar?: string;
  unit: string;
  required: string;
  available: string;
};
export type InventoryAvailability = {
  available: boolean;
  issue?: string | null;
  product_id?: string;
  shortages: Shortage[];
};
export type CatalogAvailability = InventoryAvailability & {
  product_id: string;
  variant_id: string | null;
};

export function inventoryLines(lines: CounterLine[]) {
  return lines.map((line) => ({
    product_id: line.product.id,
    variant_id: line.variantId,
    modifier_ids: line.modifierIds,
    quantity: line.quantity,
  }));
}
export async function counterInventory<T>(
  branch: string,
  lines?: CounterLine[],
) {
  if (typeof navigator !== 'undefined' && !navigator.onLine)
    throw new Error('COUNTER_INVENTORY_OFFLINE');
  const { data, error } = await supabase.rpc('counter_inventory_status', {
    p_branch: branch,
    p_items: lines ? inventoryLines(lines) : null,
  });
  if (error) throw error;
  return data as T;
}
export function inventoryMessage(
  status: InventoryAvailability | undefined,
  language: string,
) {
  if (!status || status.available) return '';
  const ar = language === 'ar';
  if (status.shortages.length) {
    const details = status.shortages.map((s) => {
      const name = (ar && s.name_ar) || s.name;
      const required = formatQuantity(s.required, language, 6),
        available = formatQuantity(s.available, language, 6);
      return ar
        ? `${name}: المطلوب ${required} ${s.unit}، المتاح ${available} ${s.unit}`
        : `${name}: required ${required} ${s.unit}, available ${available} ${s.unit}`;
    });
    return (
      (ar ? 'المخزون غير كافٍ: ' : 'Insufficient inventory: ') +
      details.join(' • ')
    );
  }
  const messages: Record<string, [string, string]> = {
    RECIPE_MISSING: ['Recipe not configured.', 'لم تُضبط وصفة المنتج.'],
    MODIFIER_RECIPE_MISSING: [
      'An extra has no configured recipe.',
      'لم تُضبط وصفة إحدى الإضافات.',
    ],
    RECIPE_INCOMPLETE: ['Recipe incomplete.', 'الوصفة غير مكتملة.'],
    INVALID_INGREDIENT: [
      'Recipe ingredient unavailable.',
      'أحد مكونات الوصفة غير متاح.',
    ],
    INVALID_REPLACEMENT: [
      'Invalid ingredient replacement.',
      'استبدال مكون غير صالح.',
    ],
    PRODUCT_UNAVAILABLE: ['Product unavailable.', 'المنتج غير متاح.'],
  };
  return (messages[status.issue ?? ''] ?? [
    'Inventory availability could not be confirmed.',
    'تعذر التأكد من توفر المخزون.',
  ])[ar ? 1 : 0];
}
