import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  Lock,
  MessageSquareText,
  PhoneMissed,
  Send,
} from 'lucide-react';
import type { OrderMessage, OrderMessageSenderRole } from '../types';
import {
  isMissingColumnError,
  isPermissionDeniedError,
  isSchemaMissingError,
  mapOrderMessageRow,
  supabase,
  SUPABASE_ORDER_MESSAGES_SQL,
} from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dispatchOrderChatRead } from '../hooks/useOrderChatUnread';

export interface OrderChatContext {
  orderId: string;
  orderNumber: string;
  currentRole: OrderMessageSenderRole;
  counterpartName: string;
  canSend: boolean;
  initialTab?: 'call' | 'chat';
}

interface OrderChatBoxProps {
  chat: OrderChatContext;
  onToast?: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const QUICK_REPLIES_RIDER: Array<{ bn: string; en: string }> = [
  { bn: 'আমি ৫ মিনিটে পৌঁছাচ্ছি', en: 'Arriving in 5 minutes' },
  { bn: 'বাসার গেটের সামনে আছি', en: 'I am at the gate' },
  { bn: 'অনুগ্রহ করে কল রিসিভ করুন', en: 'Please pick up the call' },
];

const QUICK_REPLIES_CUSTOMER: Array<{ bn: string; en: string }> = [
  { bn: 'আমি নিচে আসছি', en: 'Coming downstairs' },
  { bn: 'একটু অপেক্ষা করুন', en: 'Please wait a moment' },
  { bn: 'গেটে এসে মেসেজ দিন', en: 'Message me at the gate' },
];

export const OrderChatBox: React.FC<OrderChatBoxProps> = ({ chat, onToast }) => {
  const { firebaseUser, profile } = useAuth();
  const { tr, time } = useLanguage();
  const uid = firebaseUser?.id;

  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [readReceiptsReady, setReadReceiptsReady] = useState(true);
  const [errorText, setErrorText] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const markingReadRef = useRef(false);

  const markIncomingAsRead = useCallback(async () => {
    if (!uid || !chat.orderId || !chat.canSend || markingReadRef.current) return;
    markingReadRef.current = true;
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('order_messages')
        .update({ read_at: nowIso, read_by: uid })
        .eq('order_id', chat.orderId)
        .neq('sender_id', uid)
        .is('read_at', null);

      if (error) {
        if (isMissingColumnError(error) || isSchemaMissingError(error)) {
          setReadReceiptsReady(false);
        }
        return;
      }

      setReadReceiptsReady(true);
      dispatchOrderChatRead(chat.orderId);
      setMessages((prev) =>
        prev.map((m) =>
          m.senderId !== uid && !m.readAt
            ? { ...m, readAt: m.readAt || nowIso, readBy: m.readBy || uid }
            : m
        )
      );
    } finally {
      markingReadRef.current = false;
    }
  }, [chat.canSend, chat.orderId, uid]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    if (!uid || !chat.orderId) return;
    let active = true;
    setLoading(true);
    setErrorText('');
    setSchemaMissing(false);

    const loadMessages = async () => {
      const { data, error } = await supabase
        .from('order_messages')
        .select('*')
        .eq('order_id', chat.orderId)
        .order('created_at', { ascending: true })
        .limit(200);

      if (!active) return;
      if (error) {
        if (isSchemaMissingError(error)) {
          setSchemaMissing(true);
        } else if (isPermissionDeniedError(error)) {
          setErrorText(
            tr(
              'এই অর্ডারের চ্যাটে এখন আপনার অ্যাক্সেস নেই (অর্ডার শেষ বা রাইডার পরিবর্তন হতে পারে)।',
              'You no longer have access to this order chat.'
            )
          );
        } else {
          setErrorText(error.message || tr('মেসেজ লোড করা যায়নি।', 'Could not load messages.'));
        }
        setLoading(false);
        return;
      }
      const mapped = (data || []).map((row) => mapOrderMessageRow(row as Record<string, unknown>));
      setMessages(mapped);
      setLoading(false);

      // Mark unread incoming messages as read immediately on opening chat
      if (mapped.some((m) => m.senderId !== uid && !m.readAt)) {
        void markIncomingAsRead();
      } else {
        dispatchOrderChatRead(chat.orderId);
      }
    };

    void loadMessages();

    const channel = supabase
      .channel(`order-chat-${chat.orderId}-${uid}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'order_messages',
          filter: `order_id=eq.${chat.orderId}`,
        },
        (payload) => {
          const raw = payload.new as Record<string, unknown> | undefined;
          if (!raw || !raw.id) return;
          const incoming = mapOrderMessageRow(raw);
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          if (incoming.senderId !== uid) {
            void markIncomingAsRead();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'order_messages',
          filter: `order_id=eq.${chat.orderId}`,
        },
        (payload) => {
          const raw = payload.new as Record<string, unknown> | undefined;
          if (!raw || !raw.id) return;
          const updated = mapOrderMessageRow(raw);
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
          );
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [uid, chat.orderId, markIncomingAsRead]);

  const sendMessage = async (rawText: string) => {
    const clean = rawText.trim().slice(0, 600);
    if (!clean || !uid || !chat.canSend || sending) return;
    setSending(true);
    setErrorText('');
    try {
      const { data, error } = await supabase
        .from('order_messages')
        .insert({
          order_id: chat.orderId,
          sender_id: uid,
          sender_role: chat.currentRole,
          sender_name: (profile?.name || '').trim().slice(0, 100),
          message: clean,
        })
        .select('*')
        .single();

      if (error) {
        if (isSchemaMissingError(error)) {
          setSchemaMissing(true);
        } else {
          const msg = isPermissionDeniedError(error)
            ? tr(
                'এই অর্ডারে এখন মেসেজ পাঠানো যাচ্ছে না (অর্ডার শেষ বা রাইডার পরিবর্তন হয়েছে)।',
                'Cannot send messages for this order right now.'
              )
            : error.message || tr('মেসেজ পাঠানো যায়নি।', 'Could not send message.');
          setErrorText(msg);
          onToast?.(msg, 'error');
        }
        return;
      }

      if (data) {
        const saved = mapOrderMessageRow(data as Record<string, unknown>);
        setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
      }
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(draft);
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_ORDER_MESSAGES_SQL);
      setCopiedSql(true);
      onToast?.(tr('order_messages SQL কপি হয়েছে!', 'order_messages SQL copied!'), 'success');
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const quickReplies =
    chat.currentRole === 'rider' ? QUICK_REPLIES_RIDER : QUICK_REPLIES_CUSTOMER;

  return (
    <div className="flex flex-col space-y-2.5">
      {/* Privacy scope indicator */}
      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F6F8F7] border border-slate-200/80 text-[11px] text-[#54656F]">
        <Lock className="w-3.5 h-3.5 text-[#075E54] shrink-0" />
        <span className="leading-snug">
          {tr(
            `শুধুমাত্র অর্ডার ${chat.orderNumber}-এর জন্য ব্যক্তিগত চ্যাট। ডেলিভারি শেষ বা রাইডার পরিবর্তন হলে বন্ধ হয়ে যাবে।`,
            `Private chat strictly for order ${chat.orderNumber}. Closes after delivery or reassignment.`
          )}
        </span>
      </div>

      {/* Schema missing setup helper */}
      {schemaMissing ? (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs text-amber-950">
          <p className="font-bold">
            {tr(
              'ইন-অ্যাপ চ্যাট চালু করতে Supabase SQL Editor-এ order_messages মাইগ্রেশন SQL রান করুন।',
              'Run the order_messages migration SQL in Supabase SQL Editor to enable in-app chat.'
            )}
          </p>
          <button
            type="button"
            onClick={handleCopySql}
            className="min-h-[38px] px-3.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold inline-flex items-center gap-1.5"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSql ? tr('SQL কপি হয়েছে', 'SQL Copied') : tr('SQL কপি করুন', 'Copy SQL')}
          </button>
        </div>
      ) : (
        <>
          {!readReceiptsReady && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2">
              <span className="leading-snug">
                {tr(
                  'সিন টাইম ও মেসেজ কাউন্টার চালু করতে আপডেটেড SQL রান করুন।',
                  'Run the updated SQL to enable Seen timestamps and unread badges.'
                )}
              </span>
              <button
                type="button"
                onClick={handleCopySql}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-700 text-white font-bold text-[10px]"
              >
                {copiedSql ? tr('কপি!', 'Copied') : tr('SQL কপি', 'Copy SQL')}
              </button>
            </div>
          )}

          {/* Message list */}
          <div className="h-60 sm:h-64 overflow-y-auto overscroll-contain rounded-2xl bg-[#EFEAE2]/70 border border-slate-200/80 p-3 space-y-2">
            {loading ? (
              <div className="h-full flex items-center justify-center text-xs text-[#54656F]">
                {tr('মেসেজ লোড হচ্ছে...', 'Loading messages...')}
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-1.5 text-[#54656F]">
                <MessageSquareText className="w-7 h-7 text-[#128C7E]/60" />
                <p className="text-xs font-semibold text-[#111B21]">
                  {tr('এখনও কোনো মেসেজ নেই', 'No messages yet')}
                </p>
                <p className="text-[11px] leading-snug">
                  {tr(
                    `${chat.counterpartName}-কে দ্রুত লোকেশন বা ডেলিভারি সংক্রান্ত মেসেজ পাঠান।`,
                    `Send a quick message to ${chat.counterpartName} about this order.`
                  )}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isMine = msg.senderId === uid;
                const isMissedCall = msg.messageType === 'missed_call';

                if (isMissedCall) {
                  const missedLabel = isMine
                    ? tr(
                        'আপনি কল দিয়েছিলেন — মিসড কল',
                        'You called — missed call'
                      )
                    : msg.senderRole === 'rider'
                    ? tr(
                        'রাইডার কল দিয়েছিল — মিসড কল',
                        'Rider called — missed call'
                      )
                    : tr(
                        'কাস্টমার কল দিয়েছিল — মিসড কল',
                        'Customer called — missed call'
                      );

                  return (
                    <div key={msg.id} className="flex justify-center py-0.5">
                      <div className="max-w-[92%] px-3.5 py-2 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 shadow-xs flex items-center gap-2.5 text-xs">
                        <div className="w-7 h-7 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                          <PhoneMissed className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold leading-snug">{missedLabel}</p>
                          <p className="text-[10px] text-rose-700/90 tabular-nums mt-0.5 flex items-center gap-1 flex-wrap">
                            <span>{time(msg.createdAt)}</span>
                            {isMine && msg.readAt && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-0.5 font-semibold text-sky-700">
                                  <CheckCheck className="w-3 h-3" />
                                  {tr(`সিন ${time(msg.readAt)}`, `Seen ${time(msg.readAt)}`)}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm shadow-sm whitespace-pre-wrap break-words ${
                        isMine
                          ? 'bg-[#DCF8C6] text-[#111B21] rounded-br-sm border border-[#128C7E]/15'
                          : 'bg-white text-[#111B21] rounded-bl-sm border border-slate-200/70'
                      }`}
                    >
                      {!isMine && (
                        <p className="text-[10px] font-bold text-[#075E54] mb-0.5">
                          {msg.senderRole === 'rider'
                            ? tr('রাইডার', 'Rider')
                            : tr('কাস্টমার', 'Customer')}
                          {msg.senderName ? ` · ${msg.senderName}` : ''}
                        </p>
                      )}
                      <p className="leading-snug">{msg.message}</p>
                      <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-[#54656F] tabular-nums flex-wrap">
                        <span>{time(msg.createdAt)}</span>
                        {isMine && (
                          msg.readAt ? (
                            <span className="inline-flex items-center gap-0.5 font-bold text-sky-700">
                              <CheckCheck className="w-3.5 h-3.5" />
                              {tr(`সিন ${time(msg.readAt)}`, `Seen ${time(msg.readAt)}`)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[#54656F]/90">
                              <Check className="w-3 h-3" />
                              {tr('পাঠানো হয়েছে', 'Sent')}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          {errorText && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {errorText}
            </p>
          )}

          {/* Quick Replies */}
          {chat.canSend && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {quickReplies.map((qr) => {
                const label = tr(qr.bn, qr.en);
                return (
                  <button
                    key={qr.bn}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage(label)}
                    className="whitespace-nowrap shrink-0 px-3 py-1.5 rounded-full bg-[#E8F5E9] hover:bg-[#DCF8C6] border border-[#128C7E]/20 text-[11px] font-semibold text-[#075E54] transition disabled:opacity-50"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Composer */}
          {chat.canSend ? (
            <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-0.5">
              <input
                type="text"
                maxLength={600}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={tr('মেসেজ লিখুন...', 'Type a message...')}
                className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm focus:border-[#075E54] focus:outline-none bg-white"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label={tr('পাঠান', 'Send')}
                className="min-w-[44px] min-h-[44px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white flex items-center justify-center shrink-0 disabled:opacity-50 transition"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="rounded-xl bg-slate-100 px-3 py-2.5 text-xs text-[#54656F] text-center font-medium">
              {tr(
                'এই অর্ডারের চ্যাট বন্ধ আছে — শুধুমাত্র চলমান অর্ডারে মেসেজ পাঠানো যায়।',
                'Chat is closed — messaging is only available on active assigned orders.'
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
