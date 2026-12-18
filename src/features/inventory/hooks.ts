import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type {
  InventoryOrganization,
  InventoryScope,
  InventoryItem,
  Page,
} from './types';

export function useInventoryItemSelection(
  scope: InventoryScope,
  enabled: boolean,
  activeOnly = false,
) {
  return useQuery({
    queryKey: [
      'inventory',
      scope.userId,
      scope.organization.organization_id,
      scope.branchId,
      'item-selection',
      activeOnly,
    ],
    enabled,
    queryFn: async () => {
      const items: InventoryItem[] = [];
      for (let page = 1; ; page++) {
        const { data, error } = await supabase.rpc('inventory_read', {
          p_org: scope.organization.organization_id,
          p_branch: scope.branchId,
          p_view: 'items',
          p_page: page,
        });
        if (error) throw error;
        const result = data as Page<InventoryItem>;
        items.push(...result.rows);
        if (items.length >= result.total)
          return activeOnly ? items.filter((i) => i.active) : items;
        if (!result.rows.length) throw new Error('Incomplete item list');
      }
    },
  });
}

export function useInventoryAccess(userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['inventory-access', userId],
    enabled: !!userId && enabled,
    staleTime: 60000,
    retry: false,
    queryFn: async () => {
      const r = await supabase.rpc('inventory_context');
      if (r.error && ['PGRST202', '42P01'].includes(r.error.code))
        return [] as InventoryOrganization[];
      if (r.error) throw r.error;
      return r.data as InventoryOrganization[];
    },
  });
}
export function useInventoryRead<T>(
  scope: InventoryScope,
  view: string,
  page = 1,
  search = '',
  id: string | null = null,
  filter = '',
  enabled = true,
  rpc = 'inventory_read',
  extra: Record<string, unknown> = {},
) {
  return useQuery({
    queryKey: [
      'inventory',
      scope.userId,
      scope.organization.organization_id,
      scope.branchId,
      view,
      page,
      search,
      id,
      filter,
      rpc,
      extra,
    ],
    enabled,
    retry: false,
    queryFn: async () => {
      const r = await supabase.rpc(rpc, {
        p_org: scope.organization.organization_id,
        p_branch: scope.branchId,
        p_view: view,
        p_page: page,
        p_search: search,
        p_id: id,
        p_filter: filter,
        ...extra,
      });
      if (r.error) throw r.error;
      return r.data as T;
    },
  });
}
export function useInventoryCommand(
  scope: InventoryScope,
  rpc = 'inventory_command',
) {
  const client = useQueryClient();
  const lock = useRef(false);
  const memory = useRef(new Map<string, string>());
  const mutation = useMutation({
    mutationFn: async ({
      action,
      payload,
    }: {
      action: string;
      payload: Record<string, unknown>;
    }) => {
      const signature = JSON.stringify([
        scope.userId,
        rpc,
        scope.organization.organization_id,
        action,
        payload,
      ]);
      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(signature),
          ),
        ),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('');
      const storageKey = `inventory-request:${hash}`;
      let key = memory.current.get(hash);
      try {
        key = key || sessionStorage.getItem(storageKey) || undefined;
      } catch {
        /* Memory fallback when storage is blocked. */
      }
      key = key || crypto.randomUUID();
      memory.current.set(hash, key);
      try {
        sessionStorage.setItem(storageKey, key);
      } catch {
        /* Keep retries in memory. */
      }
      const r = await supabase.rpc(rpc, {
        p_org: scope.organization.organization_id,
        p_action: action,
        p_key: key,
        p: payload,
      });
      if (r.error) throw r.error;
      memory.current.delete(hash);
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* Already committed. */
      }
      await client.invalidateQueries({
        queryKey: [
          'inventory',
          scope.userId,
          scope.organization.organization_id,
        ],
      });
      void client.invalidateQueries({ queryKey: ['counter-inventory'] });
      return r.data;
    },
  });
  async function executeResult(
    action: string,
    payload: Record<string, unknown>,
  ) {
    if (lock.current) return false;
    lock.current = true;
    try {
      return await mutation.mutateAsync({ action, payload });
    } finally {
      lock.current = false;
    }
  }
  async function execute(action: string, payload: Record<string, unknown>) {
    return (await executeResult(action, payload)) !== false;
  }
  return { ...mutation, execute, executeResult };
}
export function useDebouncedSearch(value: string) {
  const [search, setSearch] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(value), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return search;
}
