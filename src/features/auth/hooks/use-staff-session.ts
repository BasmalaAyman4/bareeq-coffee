import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import {
  createStaffAccountListener,
  isStaffAccessDenied,
  isStaffPrivateQuery,
} from './staff-session-policy';
export function useStaffSession(
  expectedFounder: boolean | null,
  setSelected: Dispatch<SetStateAction<any>>,
  setReceipt: Dispatch<SetStateAction<string>>,
) {
  const client = useQueryClient();
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const session = !!userId;
  useEffect(() => {
    const accountChanged = createStaffAccountListener((nextUserId) => {
      client.removeQueries({
        predicate: (query) => isStaffPrivateQuery(query.queryKey),
      });
      setSelected(null);
      setReceipt('');
      setUserId(nextUserId);
    });
    // INITIAL_SESSION initializes the dashboard. Same-user SIGNED_IN and
    // TOKEN_REFRESHED events must not tear down forms or the order queue.
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      accountChanged(s?.user.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, [client, setSelected, setReceipt]);
  const identity = useQuery({
    queryKey: ['staff', userId],
    enabled: session,
    queryFn: () => api('me'),
    retry: false,
    staleTime: 30000,
    refetchInterval: 30000,
  });
  const allowed = Boolean(
    identity.data &&
    identity.data.user === userId &&
    !isStaffAccessDenied(identity.error) &&
    !identity.data.changeRequired &&
    (expectedFounder === null ||
      identity.data.role === (expectedFounder ? 'founder' : 'cashier')),
  );

  return {
    userId,
    session,
    identity,
    allowed,
    loading: userId === undefined || (session && identity.isPending),
  };
}
