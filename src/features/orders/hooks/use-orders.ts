import { supabase } from '@/lib/supabase';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
export function useOrders(allowed: boolean, userId: string | undefined) {
  const client = useQueryClient();
  const [connection, setConnection] = useState('Connecting');
  const orders = useQuery({
    queryKey: ['orders', userId],
    enabled: !!allowed,
    queryFn: async () => {
      const r = await supabase
        .from('orders')
        .select(
          '*,order_items(*,order_item_modifiers(*)),payments(*),branches(name)',
        )
        .order('created_at', { ascending: false })
        .limit(500);
      if (r.error) throw r.error;
      const deep = new URLSearchParams(location.search).get('order');
      if (
        deep &&
        /^[0-9a-f-]{36}$/i.test(deep) &&
        !r.data.some((o) => o.id === deep)
      ) {
        const detail = await supabase
          .from('orders')
          .select(
            '*,order_items(*,order_item_modifiers(*)),payments(*),branches(name)',
          )
          .eq('id', deep)
          .maybeSingle();
        if (detail.error) throw detail.error;
        if (detail.data) return [...r.data, detail.data];
      }
      return r.data;
    },
    refetchInterval: 15000,
  });
  const previousOrders = useRef<typeof orders.data>(undefined);
  // Polling is the fallback when Realtime is disconnected. Structural
  // sharing preserves the previous reference when nothing has changed.
  useEffect(() => {
    const previous = previousOrders.current;
    previousOrders.current = orders.data;
    if (allowed && previous && orders.data && previous !== orders.data) {
      void client.invalidateQueries({
        predicate: (q) =>
          ['inventory', 'report', 'counter-inventory'].includes(
            String(q.queryKey[0]),
          ),
      });
    }
  }, [allowed, orders.data, client]);
  useEffect(() => {
    if (!allowed) return;
    const channel = supabase
      .channel('bareeq-orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          void refreshOrderInventory(client);
          void client.invalidateQueries({ queryKey: ['buzzer-queue'] });
        },
      )
      .subscribe((s) => {
        setConnection(
          s === 'SUBSCRIBED'
            ? 'Live updates connected'
            : 'Reconnecting · queue checked every 15 seconds',
        );
        if (s === 'SUBSCRIBED') {
          void refreshOrderInventory(client);
          void client.invalidateQueries({ queryKey: ['buzzer-queue'] });
        }
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [!!allowed, userId, client]);

  return { orders, connection };
}

// All order-side inventory transactions commit before these invalidations.
export function refreshOrderInventory(
  client: ReturnType<typeof useQueryClient>,
) {
  return client.invalidateQueries({
    predicate: (q) =>
      ['orders', 'inventory', 'report', 'counter-inventory'].includes(
        String(q.queryKey[0]),
      ),
  });
}
