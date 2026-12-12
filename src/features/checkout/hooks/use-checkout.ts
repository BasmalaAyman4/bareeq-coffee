import { useCart } from '@/features/cart/hooks/use-cart';
import { useMenu, useProducts } from '@/features/catalog/hooks/use-menu';
import { PENDING, secret } from '@/features/checkout/model';
import { api } from '@/services/api';
import { checkoutErrors, normalizePhone } from '../validation';
import { useEffect, useRef, useState } from 'react';
type DeliveryZone = {
  id: string;
  name_en: string;
  name_ar: string;
  governorate_id: string;
  governorate_en: string;
  governorate_ar: string;
  fee_minor: number;
  minimum_minor: number;
};
type PaymentMethods = {
  cash: boolean;
  instapay: boolean;
  zones: DeliveryZone[];
};

export function useCheckout({
  checkout = false,
  staff = false,
}: {
  checkout?: boolean;
  staff?: boolean;
}) {
  const { cart, quantity, clear } = useCart(),
    products = useProducts(),
    menu = useMenu();
  const [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [notes, setNotes] = useState(''),
    [address, setAddress] = useState(''),
    [branch, setBranch] = useState(''),
    [method, setMethod] = useState('cash'),
    [fulfillment, setFulfillment] = useState('takeaway');
  const [quote, setQuote] = useState<any>(null),
    [order, setOrder] = useState<any>(null),
    [pending, setPending] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const currentFieldErrors = checkoutErrors({
    name,
    phone,
    address,
    fulfillment,
    notes,
    staff,
  });
  const fieldErrors = validationAttempted ? currentFieldErrors : {};
  function validateDetails() {
    setValidationAttempted(true);
    setError('');
    const first = Object.keys(currentFieldErrors)[0];
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return false;
    }
    return true;
  }
  const selectedBranch = branch || menu.data?.branches[0]?.id || '';
  const methodKey = selectedBranch + ':' + fulfillment;
  const hasItems = cart.length > 0;
  const [governorate, setGovernorate] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [methodAvailability, setMethodAvailability] = useState<
    (PaymentMethods & { key: string; failed?: boolean }) | null
  >(null);
  const paymentMethods =
    methodAvailability?.key === methodKey ? methodAvailability : null;
  useEffect(() => {
    if (!hasItems || staff || !selectedBranch) return;
    let current = true;
    void api<PaymentMethods>('checkout_methods', {
      branch_id: selectedBranch,
      fulfillment,
    }).then(
      (methods) => {
        if (current) setMethodAvailability({ key: methodKey, ...methods });
      },
      () => {
        if (current)
          setMethodAvailability({
            key: methodKey,
            cash: false,
            instapay: false,
            zones: [],
            failed: true,
          });
      },
    );
    return () => {
      current = false;
    };
  }, [hasItems, staff, selectedBranch, fulfillment, methodKey]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PENDING);
      if (saved) {
        const pending = JSON.parse(saved);
        setPending(pending);
        const p = pending.order;
        setName(p.customer_name ?? '');
        setPhone(p.phone ?? '');
        setNotes(p.notes ?? '');
        setAddress(p.address ?? '');
        setBranch(p.branch_id ?? '');
        setMethod(p.payment_method ?? 'cash');
        setFulfillment(p.fulfillment ?? 'takeaway');
      }
    } catch {}
  }, []);
  const lines = cart.map((l) => ({
    ...l,
    product: products.find((p) => p.id === l.id),
  }));
  const subtotal = lines.reduce((sum, l) => {
    const p = l.product;
    return (
      sum +
      l.quantity *
        ((p?.variants.find((v) => v.id === l.variant_id)?.price_minor ??
          p?.price_minor ??
          0) +
          (p?.modifiers
            .filter((m) => l.modifier_ids.includes(m.id))
            .reduce((n, m) => n + m.price_minor, 0) ?? 0))
    );
  }, 0);
  const canOrder =
    cart.length > 0 &&
    lines.every(
      (l) =>
        l.product?.available && (l.product.price !== null || !!l.variant_id),
    );
  const zones = paymentMethods?.zones ?? [];
  const governors = Array.from(
    new Map(zones.map((zone) => [zone.governorate_id, zone])).values(),
  );
  const selectedGovernorate = governors.some(
    (zone) => zone.governorate_id === governorate,
  )
    ? governorate
    : governors.length === 1
      ? governors[0].governorate_id
      : '';
  const availableZones = zones.filter(
    (zone) => zone.governorate_id === selectedGovernorate,
  );
  const selectedZone =
    fulfillment === 'delivery'
      ? availableZones.find((zone) => zone.id === zoneId)
      : undefined;
  const deliveryReady =
    fulfillment !== 'delivery' ||
    (!!selectedZone && subtotal >= selectedZone.minimum_minor);
  const deliveryMinor = selectedZone?.fee_minor ?? 0;
  const estimatedTotal = subtotal + deliveryMinor;
  const payload = () => ({
    branch_id: selectedBranch,
    source: staff ? 'cashier' : 'web',
    fulfillment,
    ...(fulfillment === 'delivery'
      ? { address: address.trim(), delivery_zone_id: selectedZone?.id }
      : {}),
    customer_name: name.trim(),
    phone: normalizePhone(phone),
    notes: notes.trim(),
    payment_method: method,
    items: cart.map((l) => ({
      product_id: l.id,
      variant_id: l.variant_id,
      modifier_ids: l.modifier_ids,
      quantity: l.quantity,
    })),
  });
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Unable to complete request. Please retry.',
      );
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function submit(saved: any) {
    const result = await api('create', saved);
    if (result.price_changed) {
      setQuote(result.quote);
      setPending(null);
      localStorage.removeItem(PENDING);
      setError('The menu changed. Review the updated total and confirm again.');
      return;
    }
    const next = { ...saved, id: result.id };
    setPending(next);
    try {
      localStorage.setItem(PENDING, JSON.stringify(next));
    } catch {}
    clear();
    setOrder(result);
    setConfirmationOpen(true);
  }
  function dismissConfirmation() {
    setConfirmationOpen(false);
    localStorage.removeItem(PENDING);
    setPending(null);
    setOrder(null);
    setQuote(null);
    setValidationAttempted(false);
  }
  async function persistAndSubmit(activeQuote: { quote_hash: string }) {
    const saved = {
      order: { ...payload(), quote_hash: activeQuote.quote_hash },
      key: crypto.randomUUID(),
      token: secret(),
    };
    // Persist before sending; retries after a crash reuse the same request and key.
    try {
      localStorage.setItem(PENDING, JSON.stringify(saved));
    } catch {
      throw new Error(
        'Browser storage is unavailable. Enable it before placing an order so retries remain safe.',
      );
    }
    setPending(saved);
    await submit(saved);
  }
  function place() {
    return run(async () => {
      if (!validateDetails()) return;
      if (fulfillment === 'delivery' && !deliveryReady)
        throw new Error('DELIVERY_ZONE_REQUIRED');
      if (!canOrder || !quote)
        throw new Error('Review your current order total first.');
      await persistAndSubmit(quote);
    });
  }
  function confirmOrder() {
    return run(async () => {
      if (!validateDetails()) return;
      if (!canOrder)
        throw new Error(
          'Remove unavailable items or choose their required size.',
        );
      const activeQuote = quote ?? (await api('quote', { order: payload() }));
      if (!quote) setQuote(activeQuote);
      await persistAndSubmit(activeQuote);
    });
  }

  return {
    checkout,
    staff,
    cart,
    quantity,
    clear,
    products,
    menu,
    name,
    setName,
    phone,
    setPhone,
    notes,
    setNotes,
    address,
    setAddress,
    branch,
    setBranch,
    method,
    setMethod,
    paymentMethods,
    governors,
    availableZones,
    selectedGovernorate,
    selectedZone,
    deliveryReady,
    selectGovernorate(value: string) {
      setGovernorate(value);
      setZoneId('');
      setQuote(null);
    },
    selectDeliveryZone(value: string) {
      setZoneId(value);
      setQuote(null);
    },
    fulfillment,
    setFulfillment,
    quote,
    setQuote,
    order,
    setOrder,
    pending,
    setPending,
    busy,
    setBusy,
    error,
    setError,
    lock,
    selectedBranch,
    lines,
    subtotal,
    deliveryMinor,
    estimatedTotal,
    fieldErrors,
    formRef,
    validateDetails,
    canOrder,
    payload,
    run,
    submit,
    place,
    confirmOrder,
    confirmationOpen,
    setConfirmationOpen,
    dismissConfirmation,
  };
}
export type Controller = ReturnType<typeof useCheckout>;
