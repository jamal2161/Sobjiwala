import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, MessageCircle, MessageSquareText, Phone, PhoneCall, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useOrderCall } from '../context/OrderCallContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { buildWhatsAppLink } from '../utils/bengali';
import { OrderChatBox, type OrderChatContext } from './OrderChatBox';

export interface CallTarget {
  name: string;
  phone: string;
  whatsapp?: string;
  message?: string;
  roleLabel?: string;
  /** Present ONLY for active assigned Customer <-> Rider order connections. Never set for shop/admin calls. */
  orderChat?: OrderChatContext;
}

interface CallOptionsModalProps {
  target: CallTarget;
  onClose: () => void;
  onToast?: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export const CallOptionsModal: React.FC<CallOptionsModalProps> = ({
  target,
  onClose,
  onToast,
}) => {
  const { tr } = useLanguage();
  const orderCall = useOrderCall();
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'call' | 'chat'>(
    target.orderChat?.initialTab || 'call'
  );

  useEffect(() => {
    setActiveTab(target.orderChat?.initialTab || 'call');
  }, [target.orderChat?.orderId, target.orderChat?.initialTab]);

  useBodyScrollLock(true);

  const hasOrderChat = Boolean(target.orderChat);
  const canInAppCall = Boolean(hasOrderChat && target.orderChat?.canSend && orderCall);
  const telHref = `tel:${target.phone}`;
  const waHref = buildWhatsAppLink(
    target.whatsapp || target.phone,
    target.message || tr('আসসালামু আলাইকুম, কথা বলতে চাই।', 'Assalamu Alaikum, I would like to speak with you.')
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(target.phone);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleStartInAppCall = () => {
    if (!target.orderChat || !orderCall) return;
    const chat = target.orderChat;
    const counterpartRole: 'customer' | 'rider' =
      chat.currentRole === 'rider' ? 'customer' : 'rider';
    void orderCall.startOrderCall({
      orderId: chat.orderId,
      orderNumber: chat.orderNumber,
      counterpartName: target.name || chat.counterpartName,
      counterpartRole,
    });
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[75] bg-black/55 flex items-start justify-center p-4 pt-8 sm:pt-16 overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="call-options-title"
        className="w-full max-w-sm bg-white rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl border border-slate-100 animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
              {hasOrderChat && activeTab === 'chat' ? (
                <MessageSquareText className="w-5 h-5" />
              ) : (
                <Phone className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3 id="call-options-title" className="text-lg font-bold text-[#111B21] leading-snug truncate">
                {hasOrderChat && activeTab === 'chat'
                  ? tr(`অর্ডার চ্যাট (${target.orderChat!.orderNumber})`, `Order Chat (${target.orderChat!.orderNumber})`)
                  : tr('কীভাবে কল করতে চান?', 'How would you like to call?')}
              </h3>
              <p className="text-xs text-[#54656F] truncate">
                {target.roleLabel ? `${target.roleLabel} · ` : ''}
                {target.name}
              </p>
              {target.phone && (
                <p className="text-xs font-semibold text-[#075E54] tabular-nums mt-0.5">
                  {target.phone}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('বন্ধ করুন', 'Close')}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#111B21] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Order-scoped Call | Chat switcher — ONLY shown for assigned Customer <-> Rider orders */}
        {hasOrderChat && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100">
            <button
              type="button"
              onClick={() => setActiveTab('call')}
              className={`min-h-[38px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'call'
                  ? 'bg-white text-[#075E54] shadow-sm'
                  : 'text-[#54656F] hover:text-[#111B21]'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              {tr('কল অপশন', 'Call')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`min-h-[38px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'chat'
                  ? 'bg-white text-[#075E54] shadow-sm'
                  : 'text-[#54656F] hover:text-[#111B21]'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              {tr('অর্ডার চ্যাট', 'Order Chat')}
            </button>
          </div>
        )}

        {hasOrderChat && activeTab === 'chat' ? (
          <OrderChatBox chat={target.orderChat!} onToast={onToast} />
        ) : (
          <div className="space-y-2.5">
            {/* Option 0: FREE App-to-App Voice Call (ONLY for active assigned Customer <-> Rider orders) */}
            {canInAppCall && (
              <button
                type="button"
                onClick={handleStartInAppCall}
                className="w-full min-h-[62px] px-4 py-3 rounded-2xl bg-gradient-to-r from-[#075E54] to-[#128C7E] hover:from-[#064e46] hover:to-[#0f7a6e] text-white flex items-center gap-3.5 transition-all shadow-md ring-2 ring-[#25D366]/40 active:scale-[0.99]"
              >
                <div className="w-10 h-10 rounded-xl bg-[#25D366] text-[#053b18] flex items-center justify-center shrink-0 shadow-sm">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 text-left">
                  <p className="text-[15px] font-extrabold leading-tight flex items-center gap-1.5">
                    {tr('অ্যাপে কল করুন', 'Call in App')}
                    <span className="text-[10px] font-extrabold bg-[#DCF8C6] text-[#075E54] px-2 py-0.5 rounded-full">
                      {tr('ফ্রি', 'FREE')}
                    </span>
                  </p>
                  <p className="text-xs text-white/90 leading-tight mt-0.5">
                    {tr('সিম বা হোয়াটসঅ্যাপ ছাড়াই সরাসরি কথা বলুন', 'No SIM cost or WhatsApp needed')}
                  </p>
                </div>
              </button>
            )}

            {target.phone.trim() ? (
              <>
                {/* Option 1: Cellular Phone Call */}
                <a
                  href={telHref}
                  onClick={onClose}
                  className={`w-full min-h-[56px] px-4 py-3 rounded-2xl flex items-center gap-3.5 transition-colors ${
                    canInAppCall
                      ? 'bg-slate-100 hover:bg-slate-200 text-[#111B21]'
                      : 'bg-[#075E54] hover:bg-[#064e46] text-white shadow-sm'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      canInAppCall ? 'bg-white text-[#075E54] border border-slate-200' : 'bg-white/15'
                    }`}
                  >
                    <Phone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="text-[15px] font-bold leading-tight">
                      {tr('ফোনে কল করুন', 'Phone Call')}
                    </p>
                    <p className={`text-xs leading-tight mt-0.5 ${canInAppCall ? 'text-[#54656F]' : 'text-white/80'}`}>
                      {tr('সিম নেটওয়ার্কে সরাসরি কল', 'Direct cellular network call')}
                    </p>
                  </div>
                </a>

                {/* Option 2: WhatsApp Call / Chat */}
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className="w-full min-h-[56px] px-4 py-3 rounded-2xl bg-[#E8F5E9] hover:bg-[#DCF8C6] border border-[#128C7E]/25 text-[#075E54] flex items-center gap-3.5 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#25D366] text-white flex items-center justify-center shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="text-[15px] font-bold leading-tight">
                      {tr('হোয়াটসঅ্যাপে কল / চ্যাট', 'WhatsApp Call / Chat')}
                    </p>
                    <p className="text-xs text-[#075E54]/80 leading-tight mt-0.5">
                      {tr('হোয়াটসঅ্যাপ খুলে কল বা মেসেজ করুন', 'Open WhatsApp to call or message')}
                    </p>
                  </div>
                </a>
              </>
            ) : !canInAppCall ? (
              <p className="text-xs text-[#54656F] bg-slate-100 rounded-2xl px-4 py-3 text-center">
                {tr(
                  'ফোন নম্বর যুক্ত নেই — চাইলে ইন-অ্যাপ অর্ডার চ্যাটে মেসেজ পাঠান।',
                  'No phone number available — use the in-app order chat instead.'
                )}
              </p>
            ) : null}

            {/* Quick shortcut into In-App Order Chat when assigned */}
            {hasOrderChat && (
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <MessageSquareText className="w-4 h-4" />
                {tr('এই অর্ডারে টেক্সট চ্যাট করুন', 'Open In-App Order Chat')}
              </button>
            )}

            {/* Option 3: Copy Number */}
            {target.phone.trim() && (
              <button
                type="button"
                onClick={handleCopy}
                className="w-full min-h-[44px] px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#111B21] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-700" />
                    <span className="text-emerald-700">{tr('নম্বর কপি হয়েছে!', 'Number copied!')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#54656F]" />
                    <span>{tr('নম্বর কপি করুন', 'Copy Number')}</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
