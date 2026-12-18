import type { OfflineSale } from './sale-journal';
import type { ReceiptOrder } from '../receipt';

export type OfflineReceiptSnapshot = {
  sale: OfflineSale;
  branchName: string;
  employeeName: string;
  currency: string;
};

export function offlineReceiptOrder(
  snapshot: OfflineReceiptSnapshot,
): ReceiptOrder {
  const { sale, branchName, currency } = snapshot;
  return {
    id: sale.transactionId,
    number: sale.receiptReference,
    created_at: new Date(sale.createdAt).toISOString(),
    currency,
    payment_method: sale.payment.method,
    total_minor: sale.totalMinor,
    branches: { name: branchName },
    payments: [{ status: 'collected', amount_minor: sale.totalMinor }],
    order_items: sale.lines.map((line) => ({
      product_name: line.name,
      quantity: line.quantity,
      unit_minor: line.priceMinor,
      line_minor: line.priceMinor * line.quantity,
    })),
  };
}
