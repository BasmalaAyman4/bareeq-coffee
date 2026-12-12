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
export function useCounterOrder() {
  const menu = useMenu();
  const client = useQueryClient();
  const { language, isArabic } = useI18n();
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
  const retryPending = !!pendingSubmission.current;
  const [selectedBranch, setSelectedBranch] = useState('');
  const scope = useQuery({
    queryKey: ['counter-inventory', 'authorized-branches'],
    queryFn: async () => {
      const r = await supabase
        .from('organization_branches')
        .select('branch_id')
        .eq('active', true);
      if (r.error) throw r.error;
      return r.data.map((b) => b.branch_id);
    },
    refetchInterval: 15000,
    retry: false,
  });
  const authorizedBranches = (menu.data?.branches ?? []).filter((b) =>
    scope.data?.includes(b.id),
  );
  const branchId = selectedBranch
    ? authorizedBranches.some((b) => b.id === selectedBranch)
      ? selectedBranch
      : ''
    : (authorizedBranches[0]?.id ?? '');
  useEffect(() => {
    if (!selectedBranch && branchId) setSelectedBranch(branchId);
  }, [selectedBranch, branchId]);
  const inventory = useQuery({
    queryKey: ['counter-inventory', branchId, 'catalog'],
    enabled: !!branchId,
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
    enabled: !!branchId && lines.length > 0,
    queryFn: () => counterInventory<InventoryAvailability>(branchId, lines),
    refetchInterval: 10000,
    retry: false,
  });
  const productAvailability = (product: Product) => {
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
    lines.length && (cartInventory.isError || !cartInventory.data?.available)
      ? inventoryMessage(
          cartInventory.isError
            ? { available: false, shortages: [] }
            : (cartInventory.data ?? { available: false, shortages: [] }),
          language,
        )
      : '';
  const canPay =
    retryPending ||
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
    setLines((current) =>
      current.flatMap((line) =>
        line.key === key
          ? quantity > 0
            ? [{ ...line, quantity: Math.min(99, quantity) }]
            : []
          : [line],
      ),
    );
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
    enabled: !!branchId && !!selectedCandidate,
    queryFn: () =>
      counterInventory<InventoryAvailability>(branchId, selectedCandidate!),
    retry: false,
  });
  const optionIssue =
    selectedCandidate && optionInventory.data && !optionInventory.data.available
      ? inventoryMessage(optionInventory.data, language)
      : optionInventory.isError
        ? inventoryMessage({ available: false, shortages: [] }, language)
        : '';
  const canAddOption =
    !!optionInventory.data?.available &&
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
    } catch {
      setMessage(
        inventoryMessage({ available: false, shortages: [] }, language),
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
      inventory.isError
    )
      return;
    if (!product.variants.length && !product.modifiers.length) {
      void addLine(product, null, []);
      return;
    }
    setSelected(product);
  };
  const createOrder = async () => {
    if (
      !lines.length ||
      !branchId ||
      busy ||
      adding.current ||
      submitting.current ||
      !canPay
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
      const signature = JSON.stringify(order);
      const retry = pendingSubmission.current;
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
      pendingSubmission.current = request;
      const result = await api<any>('create', {
        order: { ...order, quote_hash: request.quoteHash },
        key: request.key,
        token: request.token,
      });
      if (result.price_changed) {
        pendingSubmission.current = null;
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
      )
        pendingSubmission.current = null;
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

  return {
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
    setPayment: (value: 'cash' | 'card') => {
      if (!pendingSubmission.current && !submitting.current) setPayment(value);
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
    inventory,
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
