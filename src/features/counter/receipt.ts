import site from '@/data/site.json';
import { formatMinorAmount, formatQuantity } from '@/lib/number-format';
export type ReceiptPayment = {
  status?: string | null;
  amount_minor?: number | null;
};

export type ReceiptOrder = {
  id: string;
  number: string | number;
  created_at: string;
  source?: string | null;
  payment_method: string;
  total_minor: number;
  currency?: string;
  paid_at?: string | null;
  payments?: ReceiptPayment | ReceiptPayment[] | null;
  order_items: {
    product_name: string;
    variant_name?: string;
    quantity: number;
    unit_minor: number;
    line_minor: number;
    order_item_modifiers?: { name: string }[];
  }[];
};
export const RECEIPT_SITE = 'https://basmalaayman4.github.io/bareeq-coffee/';
const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

function paidAmountMinor(order: ReceiptOrder): number {
  const payment = Array.isArray(order.payments)
    ? order.payments[0]
    : order.payments;
  if (payment) {
    return payment.status === 'collected' || payment.status === 'verified'
      ? (payment.amount_minor ?? order.total_minor)
      : 0;
  }
  if (order.paid_at || order.source === 'cashier') {
    return order.total_minor;
  }
  return 0;
}

export function receiptHtml(
  order: ReceiptOrder,
  width: 58 | 80,
  logo: string,
  qr: string,
  operator: string,
) {
  const currency = order.currency ?? site.currency;
  const amount = (minor: number) => formatMinorAmount(minor, currency, 'en-US');
  const currencyLabel = currency === 'EGP' ? 'ج.م.' : currency;
  const paidMinor = paidAmountMinor(order);
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(order.created_at));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Bareeq #${escape(order.number)}</title><style>
@page{size:auto;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:white;color:black}body{width:${width}mm;font:12px/1.35 Arial,Tahoma,sans-serif;padding:5mm 3mm 4mm}.brand{text-align:center}.logo{display:block;width:22mm;height:22mm;object-fit:contain;margin:2mm auto 3mm;filter:grayscale(1) contrast(2)}.brand strong{font-size:23px;display:block;margin-bottom:3mm}.address{font:12px/1.5 Tahoma,Arial,sans-serif;direction:rtl;margin:0}.phone{margin:1mm 0}.title{font-size:14px;font-weight:bold;margin:2mm 0}.divider{border:0;border-top:1px solid #000;margin:2mm 0}.item{border-top:1px dashed #555;padding-top:1mm;break-inside:avoid}.name{margin:0 0 1mm;overflow-wrap:anywhere}.detail{font-size:10px;margin:0 0 1mm}.row{display:flex;justify-content:space-between;gap:3mm;margin:1mm 0}.total{border-top:1px dashed #000;border-bottom:1px dashed #000;font-size:19px;font-weight:800;padding:1mm 0}.qr{display:block;width:29mm;height:29mm;margin:4mm auto}.thanks{text-align:center;margin:3mm 0 0;font-size:13px}bdi{white-space:nowrap}@media print{body{padding-top:2mm;padding-bottom:2mm}}
</style></head><body><div class="brand"><img class="logo" src="${escape(logo)}" alt=""><strong>bareeq</strong><p class="address">شارع مصطفى صفوت تقاطع محمد سيد احمد</p><p class="phone">01550030480</p><p class="title">Simplified tax invoice</p></div><hr class="divider"><div>Invoice No.: ${escape(order.number)}</div><div>${escape(date)}</div><div>User: ${escape(operator)}</div>
${order.order_items.map((i) => `<div class="item"><p class="name">${escape(i.product_name)}</p>${i.variant_name ? `<p class="detail">${escape(i.variant_name)}</p>` : ''}${i.order_item_modifiers?.length ? `<p class="detail">${i.order_item_modifiers.map((m) => escape(m.name)).join(' · ')}</p>` : ''}<div class="row"><span>${formatQuantity(i.quantity, 'en-US')} x ${amount(i.unit_minor)} <bdi>${escape(currencyLabel)}</bdi></span><span>${amount(i.line_minor)} <bdi>${escape(currencyLabel)}</bdi></span></div></div>`).join('')}
<div class="row total"><span>TOTAL:</span><span>${amount(order.total_minor)} <bdi>${escape(currencyLabel)}</bdi></span></div><div class="row"><span>${order.payment_method === 'card' ? 'Visa' : 'Cash'}:</span><span>${amount(order.total_minor)} <bdi>${escape(currencyLabel)}</bdi></span></div><div class="row"><span>Paid amount:</span><span>${amount(paidMinor)} <bdi>${escape(currencyLabel)}</bdi></span></div><img class="qr" src="${escape(qr)}" alt="Bareeq website QR"><p class="thanks">So glad you visited bareeq</p></body></html>`;
}
