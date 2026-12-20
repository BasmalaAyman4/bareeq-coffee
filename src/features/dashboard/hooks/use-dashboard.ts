import { useStaffSession } from '@/features/auth/hooks/use-staff-session';
import { useOrderAlerts } from '@/features/orders/hooks/use-order-alerts';
import {
  useOrders,
  refreshOrderInventory,
} from '@/features/orders/hooks/use-orders';
import { cashierCanSeeOrder } from '@/features/orders/order-display';
import { useMoney } from '@/i18n/use-money';
import { useI18n } from '@/i18n/i18n-provider';
import {
  inventoryMessage,
  type Shortage,
} from '@/features/counter/inventory-availability';
import { api } from '@/services/api';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
export function useDashboard() {
  const money = useMoney();
  const { language, isArabic } = useI18n();
  const client = useQueryClient();
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [showPassword, setShowPassword] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [requestedView, setView] = useState<string>(),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<any>(null),
    [receipt, setReceipt] = useState('');
  const actionLock = useRef(false);
  const { userId, session, identity, allowed, loading } = useStaffSession(
    setSelected,
    setReceipt,
  );
  const founder = identity.data?.role === 'founder';
  const defaultView = founder ? 'overview' : 'counter';
  const view =
    requestedView &&
    (founder || ['counter', 'orders', 'active-orders'].includes(requestedView))
      ? requestedView
      : defaultView;
  const { orders, connection } = useOrders(!!allowed, identity.data?.user);
  const {
    alert,
    setAlert,
    sound,
    pushReady,
    enabling,
    notificationMessage,
    enableAlerts,
    unreadCount,
  } = useOrderAlerts({
    founder,
    allowed: !!allowed,
    orders,
    selected,
    setSelected,
    userId: identity.data?.user,
    view,
  });
  useEffect(() => {
    setFilter('all');
    const params = new URLSearchParams(location.search);
    setView(
      params.has('order')
        ? 'orders'
        : founder
          ? params.get('view') === 'inventory_overview'
            ? 'inventory'
            : 'overview'
          : 'counter',
    );
  }, [founder, userId]);
  useEffect(() => {
    if (selected && orders.data)
      setSelected(orders.data.find((o) => o.id === selected.id) ?? null);
  }, [orders.data]);
  async function run(fn: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      const shortages = (e as { shortages?: Shortage[] })?.shortages;
      setError(
        shortages?.length
          ? inventoryMessage({ available: false, shortages }, language)
          : e instanceof Error
            ? e.message
            : 'Request failed',
      );
    } finally {
      setBusy(false);
      actionLock.current = false;
    }
  }
  async function transition(order: any, next: string) {
    if (next === 'new' || next === 'payment_rejected') return;
    const reason =
      next === 'cancelled' ? window.prompt('Reason (required)') : '';
    if (reason === null || (next === 'cancelled' && !reason?.trim())) return;
    await run(async () => {
      await api('transition', { id: order.id, next, reason: reason ?? '' });
      await refreshOrderInventory(client);
    });
  }
  async function collectPayment(order: any) {
    if (
      !window.confirm(
        (isArabic
          ? 'أكد استلام المبلغ فعلياً: '
          : 'Confirm the payment was actually received: ') +
          money(order.total_minor, order.currency),
      )
    )
      return;
    const reference =
      order.payment_method === 'instapay'
        ? window.prompt(
            isArabic
              ? 'مرجع التحويل (اختياري)'
              : 'Transfer reference (optional)',
          )
        : '';
    if (reference === null) return;
    await run(async () => {
      await api('collect_payment', { id: order.id, reference });
      await refreshOrderInventory(client);
    });
  }
  // RLS already prevents an unverified InstaPay order from being downloaded by
  // a Cashier. This second check protects the rendered queue as well, even if
  // a stale cache or a future query changes accidentally.
  const permittedOrders = founder
    ? (orders.data ?? [])
    : (orders.data ?? []).filter(cashierCanSeeOrder);
  const visible = permittedOrders.filter(
    (o) =>
      (filter === 'all' || filter === 'pending'
        ? filter === 'all' || o.status === 'awaiting_payment_verification'
        : ![
            'completed',
            'cancelled',
            'payment_rejected',
            'awaiting_receipt',
          ].includes(o.status)) &&
      `${o.number} ${o.customer_name} ${o.phone}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );

  return {
    userId,
    founder,
    client,
    session,
    email,
    setEmail,
    password,
    setPassword,
    showPassword,
    setShowPassword,
    error,
    setError,
    busy,
    setBusy,
    view,
    setView,
    search,
    setSearch,
    filter,
    setFilter,
    selected,
    setSelected,
    receipt,
    setReceipt,
    connection,
    alert,
    setAlert,
    actionLock,
    loading,
    identity,
    allowed,
    orders,
    run,
    transition,
    collectPayment,
    permittedOrders,
    visible,
    sound,
    pushReady,
    enabling,
    notificationMessage,
    enableAlerts,
    unreadCount,
  };
}
export type DashboardController = ReturnType<typeof useDashboard>;
