export const statusTone = (status: string, order?: any) => {
  if (order?.source === 'cashier') return 'success';
  if (['completed', 'ready'].includes(status)) return 'success';
  if (['cancelled', 'payment_rejected'].includes(status)) return 'danger';
  if (['awaiting_payment_verification', 'awaiting_receipt'].includes(status))
    return 'warning';
  if (['new', 'accepted', 'preparing'].includes(status)) return 'brand';
  return 'neutral';
};
export const statusLabel = (status: string, order?: any) => {
  if (
    order?.source === 'cashier' &&
    status === 'completed' &&
    paymentStatus(order) === 'collected'
  )
    return 'Paid at counter';
  return status.replaceAll('_', ' ');
};
type OrderPayment = {
  status?: string | null;
  amount_minor?: number | string | null;
};
type OrderWithPayment = { payments?: OrderPayment | OrderPayment[] | null };
// The database has one payment per order. PostgREST may represent the
// relationship as an object or an array depending on its schema metadata.
export const paymentRecord = (order: OrderWithPayment) =>
  Array.isArray(order.payments) ? order.payments[0] : order.payments;
export const paymentStatus = (order: OrderWithPayment) =>
  paymentRecord(order)?.status;
export const isPaymentCollected = (order: OrderWithPayment) => {
  const status = paymentStatus(order);
  return status === 'collected' || status === 'verified';
};
export const isOrderPaymentOutstanding = (
  order: OrderWithPayment & { status: string },
) =>
  !['cancelled', 'payment_rejected'].includes(order.status) &&
  !isPaymentCollected(order);
export const cashierCanSeeOrder = (order: any) =>
  order.source === 'cashier' ||
  (order.source === 'web' &&
    (order.payment_collection_mode === 'on_delivery' ||
      order.payment_method === 'cash' ||
      paymentStatus(order) === 'verified'));
export const cashierActionableOrder = (order: any) =>
  order.source === 'web' &&
  order.status === 'new' &&
  (order.payment_collection_mode === 'on_delivery' ||
    order.payment_method === 'cash' ||
    paymentStatus(order) === 'verified');
export const orderTypeLabel = (order: any) =>
  order.source === 'web'
    ? order.fulfillment === 'delivery'
      ? 'Online · Delivery'
      : 'Online'
    : order.source === 'cashier'
      ? 'Counter sale'
      : order.fulfillment === 'dine_in'
        ? 'Dine-in'
        : 'Takeaway';
