import React from 'react';
import { createPortal } from 'react-dom';
import { BellRing, CheckCircle2, MapPin, VolumeX } from 'lucide-react';
import type { Order } from '../types';
import { getAlarmToneMeta, type AlarmToneId } from '../lib/alarmAudio';
import { useLanguage } from '../context/LanguageContext';

interface ActiveOrderAlarmOverlayProps {
  mode: 'shop' | 'rider';
  order: Order;
  extraCount?: number;
  toneId: AlarmToneId;
  busy?: boolean;
  onPrimaryAction: (order: Order) => void;
  onMute: () => void;
}

/**
 * Full-visibility alert overlay when a new order (Admin/Shop) or new delivery
 * assignment (Rider) triggers the alarm. Clicking Confirm/Accept or Mute stops ringing.
 */
export const ActiveOrderAlarmOverlay: React.FC<ActiveOrderAlarmOverlayProps> = ({
  mode,
  order,
  extraCount = 0,
  toneId,
  busy = false,
  onPrimaryAction,
  onMute,
}) => {
  const { tr, num, taka } = useLanguage();
  const tone = getAlarmToneMeta(toneId);
  const isShop = mode === 'shop';

  const content = (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-[130] bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
    >
      <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl border-2 border-[#075E54] overflow-hidden">
        {/* Pulsing Top Strip */}
        <div
          className={`px-5 py-4 text-white flex items-center gap-3.5 ${
            isShop
              ? 'bg-gradient-to-r from-[#075E54] to-[#128C7E]'
              : 'bg-gradient-to-r from-amber-600 to-orange-600'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0 animate-bounce">
            <BellRing className="w-7 h-7 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-extrabold leading-tight">
              {isShop
                ? tr('নতুন অর্ডার এসেছে!', 'New Order Received!')
                : tr('নতুন ডেলিভারি অ্যাসাইন হয়েছে!', 'New Delivery Assigned!')}
            </p>
            <p className="text-xs text-white/90 mt-0.5 truncate">
              {tr(`টোন: ${tone.nameBn}`, `Tone: ${tone.nameEn}`)}
              {extraCount > 0
                ? tr(
                    ` · আরও ${num(extraCount)}টি অপেক্ষায়`,
                    ` · +${num(extraCount)} more waiting`
                  )
                : ''}
            </p>
          </div>
        </div>

        {/* Order Summary */}
        <div className="p-5 space-y-4">
          <div className="rounded-2xl bg-[#F6F8F7] border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#111B21] tabular-nums">
                {order.orderNumber}
              </span>
              <span className="text-lg font-extrabold text-[#075E54] tabular-nums">
                {taka(order.total)}
              </span>
            </div>
            <div className="text-sm font-semibold text-[#111B21]">
              {order.customerName}
              {order.customerPhone ? (
                <span className="text-xs font-normal text-[#54656F] ml-2 tabular-nums">
                  ({order.customerPhone})
                </span>
              ) : null}
            </div>
            {order.addressText ? (
              <p className="text-xs text-[#54656F] flex items-start gap-1.5 leading-snug">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#075E54]" />
                <span className="line-clamp-2">{order.addressText}</span>
              </p>
            ) : null}
            <p className="text-xs text-[#54656F]">
              {tr(
                `মোট পণ্য: ${num(order.items.length)}টি · ${
                  order.paymentMethod === 'cod' ? 'ক্যাশ অন ডেলিভারি' : order.paymentMethod.toUpperCase()
                }`,
                `${num(order.items.length)} item(s) · ${
                  order.paymentMethod === 'cod' ? 'Cash on Delivery' : order.paymentMethod.toUpperCase()
                }`
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => onPrimaryAction(order)}
              className="min-h-[50px] px-4 rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors active:scale-[0.98] disabled:opacity-60"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              {busy
                ? tr('প্রসেস হচ্ছে...', 'Processing...')
                : isShop
                  ? tr('কনফার্ম করুন', 'Confirm Order')
                  : tr('একসেপ্ট করুন', 'Accept Delivery')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onMute}
              className="min-h-[50px] px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98] disabled:opacity-60"
            >
              <VolumeX className="w-5 h-5 shrink-0 text-red-600" />
              {tr('মিউট / বন্ধ করুন', 'Mute Alarm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
