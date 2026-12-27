import React, { useEffect, useState } from 'react';
import { BellRing, Volume2 } from 'lucide-react';
import {
  isAlarmAudioUnlocked,
  playAlarmTonePreview,
  subscribeAlarmAudioUnlock,
  unlockAlarmAudio,
  type AlarmToneId,
} from '../lib/alarmAudio';
import { useLanguage } from '../context/LanguageContext';

interface AlarmAudioBannerProps {
  enabled: boolean;
  toneId: AlarmToneId;
  volume: number;
  roleLabelBn: string;
  roleLabelEn: string;
  /** Optionally also request browser push Notification permission on tap */
  requestNotificationPerm?: boolean;
  onUnlocked?: () => void;
  className?: string;
}

/**
 * One-tap banner that satisfies mobile browser autoplay policies so
 * Web Audio API alarms can ring instantaneously on incoming orders/assignments.
 */
export const AlarmAudioBanner: React.FC<AlarmAudioBannerProps> = ({
  enabled,
  toneId,
  volume,
  roleLabelBn,
  roleLabelEn,
  requestNotificationPerm = true,
  onUnlocked,
  className = '',
}) => {
  const { tr } = useLanguage();
  const [unlocked, setUnlocked] = useState<boolean>(() => isAlarmAudioUnlocked());
  const [activating, setActivating] = useState(false);

  useEffect(() => subscribeAlarmAudioUnlock(setUnlocked), []);

  if (!enabled || unlocked) return null;

  const handleActivate = async () => {
    setActivating(true);
    try {
      const ok = await unlockAlarmAudio();
      if (ok) {
        // Gentle confirmation chime using admin's chosen tone
        void playAlarmTonePreview(toneId, Math.min(volume, 0.55));
      }
      if (
        requestNotificationPerm &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => {});
      }
      onUnlocked?.();
    } finally {
      setActivating(false);
    }
  };

  return (
    <div
      className={`rounded-2xl bg-amber-50 border border-amber-300 px-3.5 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
          <BellRing className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-amber-950 leading-tight">
            {tr('অ্যালার্ম সাউন্ড সক্রিয় করুন', 'Enable Alarm Sound')}
          </p>
          <p className="text-xs text-amber-900/90 mt-0.5 leading-snug">
            {tr(
              `${roleLabelBn} এলে স্পষ্ট অ্যালার্ম বাজাতে একবার ট্যাপ করুন।`,
              `Tap once so loud alerts play when ${roleLabelEn} arrives.`
            )}
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={activating}
        onClick={() => void handleActivate()}
        className="min-h-[42px] px-4 rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 shrink-0 transition-colors active:scale-[0.98] disabled:opacity-70"
      >
        <Volume2 className="w-4 h-4 shrink-0" />
        {activating ? tr('চালু হচ্ছে...', 'Enabling...') : tr('সাউন্ড চালু করুন', 'Enable Sound')}
      </button>
    </div>
  );
};
