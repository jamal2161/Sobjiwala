import React, { useEffect, useState } from 'react';
import { BellOff, BellRing } from 'lucide-react';
import {
  getAlarmPref,
  playAlarmTonePreview,
  setAlarmPref,
  stopAlarmSound,
  subscribeAlarmPref,
  unlockAlarmAudio,
  type AlarmPrefRole,
  type AlarmToneId,
} from '../lib/alarmAudio';
import { useLanguage } from '../context/LanguageContext';

interface ProfileAlarmToggleCardProps {
  role: AlarmPrefRole;
  /** Whether the admin globally enables alarms for this role */
  globallyEnabled: boolean;
  toneId: AlarmToneId;
  volume: number;
  onToast?: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

/**
 * Persistent ON/OFF alarm sound card displayed exclusively inside
 * the Admin Profile and Rider Profile sections.
 */
export const ProfileAlarmToggleCard: React.FC<ProfileAlarmToggleCardProps> = ({
  role,
  globallyEnabled,
  toneId,
  volume,
  onToast,
}) => {
  const { tr } = useLanguage();
  const [enabled, setEnabled] = useState<boolean>(() => getAlarmPref(role));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEnabled(getAlarmPref(role));
    return subscribeAlarmPref(role, setEnabled);
  }, [role]);

  const handleToggle = async () => {
    const next = !enabled;
    setBusy(true);
    try {
      setAlarmPref(role, next);
      setEnabled(next);

      if (next) {
        const ok = await unlockAlarmAudio();
        if (ok && globallyEnabled) {
          void playAlarmTonePreview(toneId, Math.min(volume, 0.55));
        }
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'default'
        ) {
          void Notification.requestPermission().catch(() => {});
        }
        onToast?.(
          tr(
            'অর্ডার অ্যালার্ম চালু করা হয়েছে — এখন সবসময় চালু থাকবে।',
            'Order alarm enabled — it will stay ON permanently.'
          ),
          'success'
        );
      } else {
        stopAlarmSound();
        onToast?.(
          tr(
            'অর্ডার অ্যালার্ম বন্ধ করা হয়েছে — আবার চালু না করা পর্যন্ত বন্ধ থাকবে।',
            'Order alarm turned OFF — it will stay OFF until turned back ON.'
          ),
          'info'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const statusText = !enabled
    ? tr(
        'বন্ধ আছে — প্রোফাইল থেকে অন না করা পর্যন্ত কোনো অ্যালার্ম বাজবে না।',
        'OFF — no alarm sound will ring until you turn it back ON.'
      )
    : !globallyEnabled
    ? role === 'rider'
      ? tr(
          'চালু রাখা আছে, তবে অ্যাডমিন প্যানেল থেকে রাইডার অ্যালার্ম বর্তমানে বন্ধ।',
          'Set to ON, though rider alarms are currently disabled by Admin.'
        )
      : tr(
          'চালু রাখা আছে, তবে শপ অ্যালার্ম সেটিংসে বর্তমানে বন্ধ।',
          'Set to ON, though shop alarms are currently turned off in settings.'
        )
    : role === 'rider'
    ? tr(
        'চালু আছে — নতুন ডেলিভারি রিকোয়েস্ট এলে সবসময় অ্যালার্ম বাজবে।',
        'ON — alarms will ring whenever a new delivery arrives.'
      )
    : tr(
        'চালু আছে — নতুন অর্ডার এলে সবসময় অ্যালার্ম বাজবে।',
        'ON — alarms will ring whenever a new order arrives.'
      );

  return (
    <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 flex items-center justify-between gap-3.5 shadow-sm">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
            enabled
              ? 'bg-[#E8F5E9] text-[#075E54]'
              : 'bg-slate-100 text-slate-500'
          }`}
        >
          {enabled ? <BellRing className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
        </div>
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm sm:text-base font-bold text-[#111B21]">
            {tr('অর্ডার অ্যালার্ম সাউন্ড', 'Order Alarm Sound')}
          </h3>
          <p className="text-xs text-[#54656F] leading-snug">{statusText}</p>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        disabled={busy}
        onClick={() => void handleToggle()}
        className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
          enabled
            ? 'bg-[#075E54] hover:bg-[#064e46] text-white'
            : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
        }`}
      >
        {enabled ? tr('চালু (ON)', 'ON') : tr('বন্ধ (OFF)', 'OFF')}
      </button>
    </section>
  );
};
