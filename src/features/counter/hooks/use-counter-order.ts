import { useMenu } from '@/features/catalog/hooks/use-menu';
import { supabase } from '@/lib/supabase';
import { CounterLine, unitPrice } from '@/features/counter/model';
import { api } from '@/services/api';
import { type Product } from '@/types/catalog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n/i18n-provider';
import {
  counterInventory,
  inventoryMessage,
  type CatalogAvailability,
  type InventoryAvailability,
} from '../inventory-availability';
import { refreshOrderInventory } from '@/features/orders/hooks/use-orders';
import type { ReceiptTracking } from '../receipt';
import { saveCounterCatalog } from '../offline/catalog-storage';

import {
  checkOfflineCart,
  restoreCart,
  type OfflineRegisterController,
} from '../offline/use-offline-register';
import { OfflineStockError } from '../offline/sale-journal';
import type { OfflineReceiptSnapshot } from '../offline/offline-receipt';

export function useCounterOrder(
  userId?: string,
  offline?: OfflineRegisterController,
) {
  const [catalogStorageFailed, setCatalogStorageFailed] = useState(false);
  const onlineMenu = useMenu();
  const [networkOffline, setNetworkOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );
  useEffect(() => {
    const update = () => setNetworkOffline(!navigator.onLine);
    window.addEventListener('offline', update);
    window.addEventListener('online', update);
    return () => {
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
    };
  }, []);
  const offlineMode = networkOffline || !!offline?.disconnected;
  const register = offlineMode ? offline?.register : undefined;
  const menu = register
    ? {
        ...onlineMenu,
        isPending: false,
        isError: false,
        data: {
          ...register.catalog,
          availability: [],
          branches: [
            {
              id: register.enrollment.branchId,
              name: register.enrollment.branchName,
            },
          ] as NonNullable<typeof onlineMenu.data>['branches'],
        },
      }
    : onlineMenu;
  const [offlineSnapshot, setOfflineSnapshot] =
    useState<OfflineReceiptSnapshot>();
  const client = useQueryClient();
  const { language, isArabic } = useI18n();
  const offlineAuthorizationIssue = isArabic
    ? 'فعّل تصريح البيع بدون إنترنت لهذا الجهاز أولًا.'
    : 'Initialize an authorized offline workspace on this device first.';
  const inventoryMode = () => offlineMode || !navigator.onLine;
  const offlineInventoryError = (error: unknown) =>
    error instanceof OfflineStockError
      ? inventoryMessage(
          { available: false, shortages: error.shortages },
          language,
        )
      : error instanceof Error &&
          ['INVALID_OFFLINE_CART', 'INVALID_OFFLINE_LINE'].includes(
            error.message,
          )
        ? isArabic
          ? 'الطلب يدعم حتى ٥٠ صنفًا و٩٩ وحدة لكل صنف.'
          : 'A cart supports up to 50 lines and 99 units per line.'
        : error instanceof Error &&
            error.message === 'OFFLINE_OPTION_UNAVAILABLE'
          ? isArabic
            ? 'هذا الخيار غير متاح للبيع بدون إنترنت.'
            : 'This option is not authorized for offline sales.'
          : offlineAuthorizationIssue;
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<CounterLine[]>([]);
  const [selected, setSelected] = useState<Product | null>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [modifierIds, setModifierIds] = useState<string[]>([]);
  const [payment, setPayment] = useState<'cash' | 'card'>('cash');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  const [checkoutReceipt, setCheckoutReceipt] = useState<{
    id: string;
    tracking?: ReceiptTracking;
  }>();
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const pendingSubmission = useRef<{
    signature: string;
    key: string;
    token: string;
    quoteHash: string;
  } | null>(null);
  const uncertaintyKey =
    userId && offline?.enabled ? 'bareeq-counter-pending:' + userId : '';
  const retryPending = !!pendingSubmission.current;
  const durableUncertainty = () =>
    uncertaintyKey && localStorage.getItem(uncertaintyKey);
  const restoredLease = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (register && restoredLease.current !== register.manifest.leaseId) {
      restoredLease.current = register.manifest.leaseId;
      setLines((previous) =>
        previous.length ? previous : restoreCart(register),
      );
      setPayment('cash');
    }
    if (!register) restoredLease.current = undefined;
  }, [register]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const scope = useQuery({
    queryKey: ['counter-inventory', 'authorized-branches', userId],
    queryFn: async () => {
      const r = await supabase
        .from('organization_branches')
        .select('branch_id,organization_id')
        .eq('active', true);
      if (r.error) throw r.error;
      return r.data;
    },
    refetchInterval: 15000,
    retry: false,
  });
  const authorizedBranches = offlineMode
    ? (menu.data?.branches ?? [])
    : (menu.data?.branches ?? []).filter((b) =>
        scope.data?.some((row) => row.branch_id === b.id),
      );
  const branchId =
    register?.enrollment.branchId ??
    (selectedBranch
      ? authorizedBranches.some((b) => b.id === selectedBranch)
        ? selectedBranch
        : ''
      : (authorizedBranches[0]?.id ?? ''));
  useEffect(() => {
    if (!selectedBranch && branchId) setSelectedBranch(branchId);
  }, [selectedBranch, branchId]);
  const branchOrganization = scope.data?.find(
    (row) => row.branch_id === branchId,
  )?.organization_id;
  const branchSettings = useQuery({
    queryKey: [
      'counter-inventory',
      'offline-currency',
      userId,
      branchOrganization,
    ],
    enabled: !!offline?.enabled && !!branchOrganization && !offlineMode,
    queryFn: async () => {
      const result = await supabase
        .from('organization_settings')
        .select('currency')
        .eq('organization_id', branchOrganization!)
        .single();
      if (result.error) throw result.error;
      return result.data.currency as string;
    },
    staleTime: 60000,
  });
  const currency = branchSettings.data;
  useEffect(() => {
    if (
      !userId ||
      !branchId ||
      !branchOrganization ||
      !menu.data ||
      !scope.isSuccess ||
      offlineMode
    )
      return;
    let current = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    void saveCounterCatalog(
      { employeeId: userId, branchId, organizationId: branchOrganization },
      { products: menu.data.products, categories: menu.data.categories },
      menu.dataUpdatedAt,
    ).then(
      () => {
        if (current) {
          setCatalogStorageFailed(false);
          const branchName = authorizedBranches.find(
            (branch) => branch.id === branchId,
          )?.name;
          if (
            offline?.enabled &&
            offline.connection === 'online' &&
            !offline.register &&
            branchName &&
            currency
          ) {
            const initialize = async (attempt = 0) => {
              try {
                await offline.initializeAutomatically({
                  organizationId: branchOrganization,
                  branchId,
                  branchName,
                  currency,
                });
                if (current) setMessage('');
              } catch (error) {
                if (!current) return;
                const failure = error as {
                  message?: string;
                  status?: number;
                  code?: string;
                };
                const reason =
                  (typeof failure.code === 'string' && failure.code) ||
                  failure.message ||
                  'OFFLINE_INITIALIZATION_FAILED';
                setMessage(
                  (isArabic
                    ? 'تعذّر تجهيز البيع بدون إنترنت: '
                    : 'Offline setup failed: ') + reason,
                );
                if (
                  attempt < 4 &&
                  (!failure.status ||
                    failure.status === 429 ||
                    failure.status >= 500) &&
                  !/FORBIDDEN|INVALID_|EXPIRED|OFFLINE_BRANCH_DEVICE_IN_USE|OFFLINE_ALLOCATION_UNAVAILABLE/.test(
                    reason,
                  )
                )
                  retryTimer = setTimeout(
                    () => void initialize(attempt + 1),
                    2000 * 2 ** attempt,
                  );
              }
            };
            void initialize();
          }
        }
      },
      () => {
        if (current) setCatalogStorageFailed(true);
      },
    );
    return () => {
      current = false;
      clearTimeout(retryTimer);
    };
  }, [
    userId,
    branchId,
    branchOrganization,
    menu.data,
    menu.dataUpdatedAt,
    scope.isSuccess,
    currency,
    offlineMode,
    offline?.connection,
  ]);
  const inventory = useQuery({
    queryKey: ['counter-inventory', branchId, 'catalog'],
    enabled: !offlineMode && !!branchId,
    queryFn: () => counterInventory<CatalogAvailability[]>(branchId),
    refetchInterval: 10000,
    retry: false,
  });
  const cartInventory = useQuery({
    queryKey: [
      'counter-inventory',
      branchId,
      'cart',
      lines.map((l) => [l.key, l.quantity]),
    ],
    enabled: !offlineMode && !!branchId && lines.length > 0,
    queryFn: () => counterInventory<InventoryAvailability>(branchId, lines),
    refetchInterval: 10000,
    retry: false,
  });
  const offlineCartIssue = (candidate: CounterLine[]) => {
    try {
      if (!register) return offlineAuthorizationIssue;
      checkOfflineCart(register, candidate, payment);
      return '';
    } catch (error) {
      return offlineInventoryError(error);
    }
  };
  const productAvailability = (product: Product) => {
    if (offlineMode && !register)
      return { available: false, shortages: [], issue: 'PRODUCT_UNAVAILABLE' };
    if (register) {
      const available = register.manifest.options.some(
        (option) =>
          option.paymentMethod === payment &&
          (option.item as { product_id: string }).product_id === product.id,
      );
      return {
        available,
        shortages: [],
        issue: available ? null : 'PRODUCT_UNAVAILABLE',
      };
    }
    const options =
      inventory.data?.filter((row) => row.product_id === product.id) ?? [];
    return options.some((row) => row.available)
      ? { available: true, shortages: [] }
      : (options[0] ?? {
          available: false,
          issue: inventory.data ? 'PRODUCT_UNAVAILABLE' : null,
          shortages: [],
        });
  };
  const variantAvailability = (product: Product, id: string | null) =>
    inventory.data?.find(
      (row) => row.product_id === product.id && row.variant_id === id,
    );
  const cartIssue =
    offlineMode && !register
      ? offlineAuthorizationIssue
      : offlineMode
        ? lines.length
          ? offlineCartIssue(lines)
          : ''
        : lines.length &&
            (cartInventory.isError || !cartInventory.data?.available)
          ? inventoryMessage(
              cartInventory.isError
                ? { available: false, shortages: [] }
                : (cartInventory.data ?? { available: false, shortages: [] }),
              language,
            )
          : '';
  const canPay = offlineMode
    ? lines.length > 0 && !offlineCartIssue(lines)
    : retryPending ||
      (!!cartInventory.data?.available &&
        !cartInventory.isError &&
        !cartInventory.isPending);
  const adding = useRef(false);
  const [validatingQuantity, setValidatingQuantity] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (!selected) return;
    setVariantId(
      selected.variants.find(
        (variant) =>
          variant.available &&
          variantAvailability(selected, variant.id)?.available,
      )?.id ??
        selected.variants.find((variant) => variant.available)?.id ??
        null,
    );
    setModifierIds([]);
  }, [selected]);

  const products = useMemo(
    () =>
      (menu.data?.products ?? []).filter((product) => {
        return (
          product.active &&
          (category === 'all' || product.category_id === category) &&
          `${product.name} ${product.category}`
            .toLowerCase()
            .includes(search.toLowerCase())
        );
      }),
    [category, menu.data, search],
  );
  const total = lines.reduce(
    (sum, line) => sum + unitPrice(line) * line.quantity,
    0,
  );
  const setQuantity = (key: string, quantity: number) => {
    if (
      pendingSubmission.current ||
      adding.current ||
      submitting.current ||
      busy ||
      !Number.isInteger(quantity)
    )
      return;
    const line = lines.find((item) => item.key === key);
    if (!line || quantity === line.quantity) return;
    if (quantity > line.quantity) {
      if (quantity === line.quantity + 1 && quantity <= 99) {
        void addLine(line.product, line.variantId, line.modifierIds);
      }
      return;
    }
    setMessage('');
    const updated = lines.flatMap((entry) =>
      entry.key === key
        ? quantity > 0
          ? [{ ...entry, quantity: Math.min(99, quantity) }]
          : []
        : [entry],
    );
    if (register && offline) {
      adding.current = true;
      void offline
        .saveCart(updated, payment)
        .then(
          () => setLines(updated),
          () => {
            setMessage(
              isArabic ? 'تعذّر حفظ السلة.' : 'Could not save the cart.',
            );
          },
        )
        .finally(() => {
          adding.current = false;
        });
    } else setLines(updated);
  };
  const candidateLines = (
    product: Product,
    selectedVariantId: string | null,
    selectedModifierIds: string[],
  ) => {
    const key = [
      product.id,
      selectedVariantId ?? '',
      ...selectedModifierIds.slice().sort(),
    ].join(':');
    const current = lines;
    const existing = current.find((line) => line.key === key);
    return existing
      ? current.map((line) =>
          line.key === key
            ? { ...line, quantity: Math.min(99, line.quantity + 1) }
            : line,
        )
      : [
          ...current,
          {
            key,
            product,
            variantId: selectedVariantId,
            modifierIds: selectedModifierIds,
            quantity: 1,
          },
        ];
  };
  const selectedCandidate =
    selected && (!selected.variants.length || variantId)
      ? candidateLines(selected, variantId, modifierIds)
      : null;
  const optionInventory = useQuery({
    queryKey: [
      'counter-inventory',
      branchId,
      'option',
      selectedCandidate?.map((l) => [l.key, l.quantity]),
    ],
    enabled: !offlineMode && !!branchId && !!selectedCandidate,
    queryFn: () =>
      counterInventory<InventoryAvailability>(branchId, selectedCandidate!),
    retry: false,
  });
  const optionIssue = offlineMode
    ? !register
      ? offlineAuthorizationIssue
      : selectedCandidate
        ? offlineCartIssue(selectedCandidate)
        : ''
    : selectedCandidate &&
        optionInventory.data &&
        !optionInventory.data.available
      ? inventoryMessage(optionInventory.data, language)
      : optionInventory.isError
        ? inventoryMessage({ available: false, shortages: [] }, language)
        : '';
  const canAddOption = offlineMode
    ? !!selectedCandidate && !offlineCartIssue(selectedCandidate)
    : !!optionInventory.data?.available &&
      !optionInventory.isError &&
      !optionInventory.isPending;
  const addLine = async (
    product: Product,
    selectedVariantId: string | null,
    selectedModifierIds: string[],
  ) => {
    if (
      pendingSubmission.current ||
      adding.current ||
      submitting.current ||
      busy ||
      !branchId
    )
      return false;
    adding.current = true;
    setValidatingQuantity(true);
    try {
      const candidate = candidateLines(
        product,
        selectedVariantId,
        selectedModifierIds,
      );
      if (inventoryMode()) {
        if (!register) throw new Error('OFFLINE_WORKSPACE_NOT_INITIALIZED');
        await offline!.saveCart(candidate, payment);
        setLines(candidate);
        setMessage('');
        return true;
      }
      const status = await counterInventory<InventoryAvailability>(
        branchId,
        candidate,
      );
      if (!status.available) {
        setMessage(inventoryMessage(status, language));
        return false;
      }
      setLines(candidate);
      setMessage('');
      return true;
    } catch (error) {
      setMessage(
        inventoryMode()
          ? offlineInventoryError(error)
          : inventoryMessage({ available: false, shortages: [] }, language),
      );
      return false;
    } finally {
      adding.current = false;
      setValidatingQuantity(false);
    }
  };
  const add = async () => {
    if (!selected || (selected.variants.length > 0 && !variantId)) return;
    if (await addLine(selected, variantId, modifierIds)) setSelected(null);
  };
  const openProduct = (product: Product) => {
    if (
      pendingSubmission.current ||
      adding.current ||
      submitting.current ||
      !productAvailability(product).available ||
      (!offlineMode && inventory.isError)
    )
      return;
    if (!product.variants.length && !product.modifiers.length) {
      void addLine(product, null, []);
      return;
    }
    setSelected(product);
  };
  const createOrder = async (confirmedOffline = false) => {
    if (
      !lines.length ||
      !branchId ||
      busy ||
      adding.current ||
      submitting.current ||
      !canPay ||
      inventoryMode() !== confirmedOffline
    )
      return;
    submitting.current = true;
    setBusy(true);
    setMessage('');
    const order = {
      branch_id: branchId,
      source: 'cashier',
      fulfillment: 'counter',
      // This is an internal snapshot required by the order record. The
      // cashier never enters it and customers do not see a name field.
      customer_name: 'Walk-in customer',
      phone: '',
      notes: '',
      payment_method: payment,
      items: lines.map((line) => ({
        product_id: line.product.id,
        variant_id: line.variantId,
        modifier_ids: line.modifierIds,
        quantity: line.quantity,
      })),
    };
    try {
      if (inventoryMode()) {
        if (!register) throw new Error(offlineAuthorizationIssue);
        if (pendingSubmission.current || durableUncertainty())
          throw new Error(
            isArabic
              ? 'راجع الطلب السابق عند عودة الاتصال.'
              : 'Reconnect to recover the previous online order before selling offline.',
          );
        checkOfflineCart(register, lines, payment);
        const snapshot = await offline!.sell(
          lines,
          payment,
          crypto.randomUUID(),
        );
        setLines([]);
        setReceiptOrderId(null);
        setOfflineSnapshot(snapshot);
        setMessage(
          isArabic
            ? 'تم حفظ الطلب على الجهاز، وهيتزامن تلقائيًا لما الإنترنت يرجع.'
            : 'Order saved on this device. It will sync automatically when you reconnect.',
        );
        return;
      }
      const signature = JSON.stringify(order);
      const stored = durableUncertainty();
      const retry =
        pendingSubmission.current ||
        (stored
          ? (JSON.parse(stored) as NonNullable<
              typeof pendingSubmission.current
            >)
          : null);
      if (retry && retry.signature !== signature)
        throw new Error('Retry the original order before making changes.');
      const request =
        retry?.signature === signature
          ? retry
          : {
              signature,
              key: crypto.randomUUID(),
              token: Array.from(
                crypto.getRandomValues(new Uint8Array(32)),
                (byte) => byte.toString(16).padStart(2, '0'),
              ).join(''),
              quoteHash: (await api<any>('quote', { order })).quote_hash,
            };
      if (uncertaintyKey)
        localStorage.setItem(uncertaintyKey, JSON.stringify(request));
      pendingSubmission.current = request;
      const result = await api<any>('create', {
        order: { ...order, quote_hash: request.quoteHash },
        key: request.key,
        token: request.token,
      });
      if (result.price_changed) {
        pendingSubmission.current = null;
        if (uncertaintyKey) localStorage.removeItem(uncertaintyKey);
        setMessage(
          'A menu price changed. Please review the updated total and press Pay again.',
        );
        return;
      }
      setLines([]);
      setCheckoutReceipt({ id: result.id, tracking: result.tracking });
      setLastOrderId(result.id);
      setReceiptOrderId(result.id);
      pendingSubmission.current = null;
      if (uncertaintyKey) localStorage.removeItem(uncertaintyKey);
      void refreshOrderInventory(client);
      setMessage(`Order #${result.number} is now in the active queue.`);
    } catch (error) {
      const failure = error as { status?: number; code?: string };
      // A confirmed database rejection has rolled back. An ambiguous network
      // failure must keep the original request key and quote for safe recovery.
      if (
        failure.status === 400 &&
        failure.code &&
        failure.code !== 'REQUEST_FAILED'
      ) {
        pendingSubmission.current = null;
        if (uncertaintyKey) localStorage.removeItem(uncertaintyKey);
      }
      if (error instanceof OfflineStockError) {
        setMessage(offlineInventoryError(error));
        return;
      }
      const details = (
        error as {
          shortages?: InventoryAvailability['shortages'];
          code?: string;
        }
      )?.shortages;
      if (details?.length)
        setMessage(
          inventoryMessage({ available: false, shortages: details }, language),
        );
      else if ((error as { code?: string })?.code === 'INSUFFICIENT_STOCK') {
        const status = await cartInventory.refetch();
        setMessage(
          inventoryMessage(
            status.data ?? { available: false, shortages: [] },
            language,
          ) ||
            (isArabic
              ? 'المخزون غير كافٍ. أعد المحاولة.'
              : 'Insufficient inventory. Please retry.'),
        );
      } else if (pendingSubmission.current)
        setMessage(
          isArabic
            ? 'لم يتم التأكد من نتيجة الطلب. أعد المحاولة بنفس الطلب ولا تُحصّل الدفع مرة أخرى.'
            : 'The order outcome is uncertain. Retry the same order; do not collect payment again.',
        );
      else
        setMessage(
          error instanceof Error
            ? error.message.replaceAll('_', ' ')
            : isArabic
              ? 'تعذر إنشاء الطلب.'
              : 'Unable to create order.',
        );
      void client.invalidateQueries({ queryKey: ['counter-inventory'] });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const recoverOnlineOrder = async () => {
    if (submitting.current || offline?.disconnected) return;
    const stored = durableUncertainty();
    if (!stored) return;
    submitting.current = true;
    setBusy(true);
    try {
      const request = JSON.parse(stored) as NonNullable<
        typeof pendingSubmission.current
      >;
      const result = await api<{
        id?: string;
        price_changed?: boolean;
        tracking?: ReceiptTracking;
      }>('create', {
        order: {
          ...JSON.parse(request.signature),
          quote_hash: request.quoteHash,
        },
        key: request.key,
        token: request.token,
      });
      if (!result.id && !result.price_changed)
        throw new Error('ONLINE_ORDER_RECOVERY_FAILED');
      localStorage.removeItem(uncertaintyKey);
      pendingSubmission.current = null;
      if (result.id) {
        setLines([]);
        setCheckoutReceipt({ id: result.id, tracking: result.tracking });
        setLastOrderId(result.id);
        setReceiptOrderId(result.id);
        void refreshOrderInventory(client);
      }
      setMessage(
        result.id
          ? ''
          : isArabic
            ? 'راجع الأسعار قبل تسجيل الطلب.'
            : 'Review the updated prices before selling.',
      );
    } catch {
      setMessage(
        isArabic
          ? 'لم يتم تأكيد الطلب السابق بعد.'
          : 'The previous order outcome is still uncertain.',
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return {
    catalogStorageFailed,
    offlineSnapshot,
    setOfflineSnapshot,
    offlineMode,
    recoverOnlineOrder,
    needsOnlineRecovery: () => !!durableUncertainty(),
    menu,
    receiptOrderId,
    checkoutTracking:
      checkoutReceipt?.id === receiptOrderId
        ? checkoutReceipt?.tracking
        : undefined,
    openLastReceipt: () => {
      setCheckoutReceipt(undefined);
      setReceiptOrderId(lastOrderId);
    },
    setReceiptOrderId,
    lastOrderId,
    category,
    setCategory,
    search,
    setSearch,
    lines,
    setLines,
    selected,
    setSelected,
    variantId,
    setVariantId,
    modifierIds,
    setModifierIds,
    payment,
    canRecordVisa:
      !offlineMode || !!register?.workspace.paymentMethods.includes('card'),
    setPayment: (value: 'cash' | 'card') => {
      if (
        (!offlineMode || register?.workspace.paymentMethods.includes(value)) &&
        !pendingSubmission.current &&
        !submitting.current
      )
        setPayment(value);
    },
    busy,
    validatingQuantity,
    setBusy,
    message,
    setMessage,
    pendingSubmission,
    branchId,
    authorizedBranches,
    selectBranch: (id: string) => {
      if (
        !lines.length &&
        !busy &&
        !adding.current &&
        !pendingSubmission.current &&
        authorizedBranches.some((b) => b.id === id)
      )
        setSelectedBranch(id);
    },
    products,
    productAvailability,
    variantAvailability,
    inventory: offlineMode
      ? { ...inventory, isError: false, isPending: false }
      : inventory,
    cartIssue,
    canPay,
    retryPending,
    optionIssue,
    canAddOption,
    total,
    setQuantity,
    addLine,
    add,
    openProduct,
    createOrder,
  };
}
export type Controller = ReturnType<typeof useCounterOrder>;
