import { useEffect, useMemo, useState } from 'react';
import { isMissingColumnError, isSchemaMissingError, supabase } from '../lib/supabase';

export interface OrderUnreadStats {
  total: number;
  textCount: number;
  missedCallCount: number;
}

export const ORDER_CHAT_READ_EVENT = 'sobjiwala-order-chat-read';

export function dispatchOrderChatRead(orderId: string): void {
  if (typeof window === 'undefined' || !orderId) return;
  window.dispatchEvent(new CustomEvent(ORDER_CHAT_READ_EVENT, { detail: { orderId } }));
}

function isMissedCallRow(row: Record<string, unknown>): boolean {
  if (row.message_type === 'missed_call') return true;
  const text = String(row.message ?? '');
  return text.startsWith('📞') && (text.includes('মিসড কল') || text.toLowerCase().includes('missed call'));
}

/**
 * Live unread order chat message & missed-call counter for active assigned orders.
 * Safely degrades if read_at / message_type columns have not been migrated yet.
 */
export function useOrderChatUnread(orderIds: string[], uid?: string) {
  const [statsByOrder, setStatsByOrder] = useState<Record<string, OrderUnreadStats>>({});
  const orderIdsKey = useMemo(
    () => Array.from(new Set(orderIds.filter(Boolean))).sort().join(','),
    [orderIds]
  );

  useEffect(() => {
    const ids = orderIdsKey ? orderIdsKey.split(',') : [];
    if (!uid || ids.length === 0) {
      setStatsByOrder({});
      return;
    }

    let active = true;
    const idSet = new Set(ids);

    const fetchUnread = async () => {
      const { data, error } = await supabase
        .from('order_messages')
        .select('id, order_id, sender_id, message, message_type, read_at')
        .in('order_id', ids)
        .neq('sender_id', uid)
        .is('read_at', null)
        .limit(500);

      if (!active) return;

      if (error) {
        if (isSchemaMissingError(error) || isMissingColumnError(error)) {
          // Schema not yet migrated for read receipts; fail quietly
          setStatsByOrder({});
        }
        return;
      }

      const next: Record<string, OrderUnreadStats> = {};
      for (const row of (data || []) as Array<Record<string, unknown>>) {
        const oid = String(row.order_id ?? '');
        if (!oid || !idSet.has(oid)) continue;
        if (!next[oid]) next[oid] = { total: 0, textCount: 0, missedCallCount: 0 };
        next[oid].total += 1;
        if (isMissedCallRow(row)) {
          next[oid].missedCallCount += 1;
        } else {
          next[oid].textCount += 1;
        }
      }
      setStatsByOrder(next);
    };

    void fetchUnread();

    const channel = supabase
      .channel(`order-chat-unread-${uid}-${ids.length}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'order_messages' },
        (payload) => {
          const raw = payload.new as Record<string, unknown> | undefined;
          if (!raw) return;
          const oid = String(raw.order_id ?? '');
          const senderId = String(raw.sender_id ?? '');
          if (!idSet.has(oid) || !senderId || senderId === uid || raw.read_at) return;
          void fetchUnread();
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'order_messages' },
        (payload) => {
          const raw = payload.new as Record<string, unknown> | undefined;
          if (!raw) return;
          const oid = String(raw.order_id ?? '');
          if (!idSet.has(oid)) return;
          void fetchUnread();
        }
      )
      .subscribe();

    const onLocalRead = (ev: Event) => {
      const detail = (ev as CustomEvent<{ orderId?: string }>).detail;
      const oid = detail?.orderId;
      if (!oid || !idSet.has(oid)) return;
      setStatsByOrder((prev) => {
        if (!prev[oid]) return prev;
        const copy = { ...prev };
        delete copy[oid];
        return copy;
      });
    };

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void fetchUnread();
      }
    };

    window.addEventListener(ORDER_CHAT_READ_EVENT, onLocalRead);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      active = false;
      window.removeEventListener(ORDER_CHAT_READ_EVENT, onLocalRead);
      document.removeEventListener('visibilitychange', onWake);
      supabase.removeChannel(channel);
    };
  }, [orderIdsKey, uid]);

  return statsByOrder;
}
