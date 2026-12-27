import React, { useEffect, useState } from 'react';
import {
  BellRing,
  Check,
  Copy,
  Play,
  RefreshCw,
  Save,
  Square,
  Store,
  Truck,
  Volume2,
} from 'lucide-react';
import {
  ALARM_TONES,
  playAlarmTonePreview,
  stopAlarmSound,
  type AlarmToneId,
} from '../../lib/alarmAudio';
import {
  SUPABASE_ALARM_SETTINGS_SQL,
  type AppAlarmSettings,
} from '../../hooks/useAlarmSettings';
import { useLanguage } from '../../context/LanguageContext';

interface AdminAlarmSettingsCardProps {
  settings: AppAlarmSettings;
  schemaError: string;
  onRetrySchema: () => void;
  onSave: (next: AppAlarmSettings) => Promise<AppAlarmSettings>;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export const AdminAlarmSettingsCard: React.FC<AdminAlarmSettingsCardProps> = ({
  settings,
  schemaError,
  onRetrySchema,
  onSave,
  onToast,
}) => {
  const { tr, num } = useLanguage();
  const [activeTab, setActiveTab] = useState<'shop' | 'rider'>('shop');
  const [draft, setDraft] = useState<AppAlarmSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [playingKey, setPlayingKey] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      stopAlarmSound();
    };
  }, []);

  const isShop = activeTab === 'shop';
  const enabled = isShop ? draft.shopAlarmEnabled : draft.riderAlarmEnabled;
  const toneId = isShop ? draft.shopAlarmToneId : draft.riderAlarmToneId;
  const loop = isShop ? draft.shopAlarmLoop : draft.riderAlarmLoop;
  const volume = isShop ? draft.shopAlarmVolume : draft.riderAlarmVolume;

  const updateCurrent = (patch: {
    enabled?: boolean;
    toneId?: AlarmToneId;
    loop?: boolean;
    volume?: number;
  }) => {
    setDraft((prev) =>
      isShop
        ? {
            ...prev,
            shopAlarmEnabled: patch.enabled ?? prev.shopAlarmEnabled,
            shopAlarmToneId: patch.toneId ?? prev.shopAlarmToneId,
            shopAlarmLoop: patch.loop ?? prev.shopAlarmLoop,
            shopAlarmVolume: patch.volume ?? prev.shopAlarmVolume,
          }
        : {
            ...prev,
            riderAlarmEnabled: patch.enabled ?? prev.riderAlarmEnabled,
            riderAlarmToneId: patch.toneId ?? prev.riderAlarmToneId,
            riderAlarmLoop: patch.loop ?? prev.riderAlarmLoop,
            riderAlarmVolume: patch.volume ?? prev.riderAlarmVolume,
          }
    );
  };

  const handleTestTone = async (id: AlarmToneId, key: string) => {
    if (playingKey === key) {
      stopAlarmSound();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    const ok = await playAlarmTonePreview(id, volume, () => {
      setPlayingKey((curr) => (curr === key ? null : curr));
    });
    if (!ok) {
      setPlayingKey(null);
      onToast(
        tr('ব্রাউজার সাউন্ড ব্লক করেছে — আবার ট্যাপ করুন।', 'Browser blocked audio — please tap again.'),
        'error'
      );
    }
  };

  const handleSave = async () => {
    stopAlarmSound();
    setPlayingKey(null);
    setSaving(true);
    try {
      await onSave(draft);
      onToast(
        tr(
          'অ্যালার্ম ও সাউন্ড সেটিংস সেভ হয়েছে — রাইডার ও দোকান অ্যাপে এখনই চালু!',
          'Alarm settings saved — synced live to Rider & Shop apps!'
        ),
        'success'
      );
    } catch (error) {
      onToast(
        (error as Error)?.message ||
          tr('অ্যালার্ম সেটিংস সেভ করা যায়নি।', 'Could not save alarm settings.'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_ALARM_SETTINGS_SQL);
      onToast(
        tr(
          'SQL কপি হয়েছে — Supabase SQL Editor-এ পেস্ট করে Run করুন।',
          'SQL copied — paste & run in Supabase SQL Editor.'
        ),
        'success'
      );
    } catch {
      onToast(
        tr(
          'কপি করা যায়নি — supabase_alarm_settings_migration.sql ফাইল থেকে কপি করুন।',
          'Could not copy — open supabase_alarm_settings_migration.sql.'
        ),
        'error'
      );
    }
  };

  return (
    <div className="space-y-4">
      {schemaError && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 text-xs text-amber-950 space-y-2.5">
          <p className="font-bold">
            {tr(
              'Supabase-এ app_alarm_settings টেবিল এখনও তৈরি হয়নি',
              'The app_alarm_settings table is not created in Supabase yet'
            )}
          </p>
          <p className="text-amber-900 leading-relaxed">
            {tr(
              'সেভ ও রিয়েলটাইম সিঙ্ক চালু করতে নিচের বাটনে চাপ দিয়ে SQL কপি করুন এবং Supabase Dashboard → SQL Editor → New Query-তে একবার Run করুন।',
              'Copy the SQL below and run it once in Supabase Dashboard → SQL Editor → New Query to enable saving & live sync.'
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="min-h-[36px] px-3 rounded-xl bg-amber-700 text-white font-bold flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              {tr('SQL কপি করুন', 'Copy SQL')}
            </button>
            <button
              type="button"
              onClick={onRetrySchema}
              className="min-h-[36px] px-3 rounded-xl bg-white border border-amber-300 text-amber-950 font-bold flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {tr('আবার চেক করুন', 'Check Again')}
            </button>
          </div>
        </div>
      )}

      {/* Role Switcher Tabs: Shop/Admin vs Rider */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 border border-slate-200">
        <button
          type="button"
          onClick={() => {
            stopAlarmSound();
            setPlayingKey(null);
            setActiveTab('shop');
          }}
          className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
            isShop ? 'bg-white text-[#075E54] shadow-sm' : 'text-[#54656F] hover:text-[#111B21]'
          }`}
        >
          <Store className="w-4 h-4 shrink-0" />
          <span className="truncate">{tr('দোকান / অ্যাডমিন', 'Shop / Admin')}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            stopAlarmSound();
            setPlayingKey(null);
            setActiveTab('rider');
          }}
          className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
            !isShop ? 'bg-white text-[#075E54] shadow-sm' : 'text-[#54656F] hover:text-[#111B21]'
          }`}
        >
          <Truck className="w-4 h-4 shrink-0" />
          <span className="truncate">{tr('রাইডার অ্যাপ', 'Rider App')}</span>
        </button>
      </div>

      {/* Enable / Disable Toggle */}
      <div className="p-3.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-sm text-[#111B21] flex items-center gap-1.5">
            <BellRing className="w-4 h-4 text-[#075E54] shrink-0" />
            {isShop
              ? tr('দোকান অ্যালার্ম চালু/বন্ধ', 'Shop Alarm ON / OFF')
              : tr('রাইডার অ্যালার্ম চালু/বন্ধ', 'Rider Alarm ON / OFF')}
          </p>
          <p className="text-xs text-[#54656F] mt-0.5">
            {isShop
              ? tr(
                  'নতুন অর্ডার এলে অ্যাডমিন প্যানেলে অ্যালার্ম বাজবে',
                  'Rings in Admin panel when a new order arrives'
                )
              : tr(
                  'নতুন ডেলিভারি অ্যাসাইন হলে রাইডারের ফোনে অ্যালার্ম বাজবে',
                  'Rings in Rider app when a delivery is assigned'
                )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => updateCurrent({ enabled: !enabled })}
          className={`min-h-[38px] px-4 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
            enabled ? 'bg-[#075E54] text-white' : 'bg-slate-200 text-slate-700'
          }`}
        >
          {enabled ? tr('চালু', 'ON') : tr('বন্ধ', 'OFF')}
        </button>
      </div>

      {/* Loop Toggle */}
      <div className="p-3.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-sm text-[#111B21]">
            {tr('একসেপ্ট / মিউট না করা পর্যন্ত বাজতে থাকবে', 'Keep ringing until Accepted / Muted')}
          </p>
          <p className="text-xs text-[#54656F] mt-0.5">
            {loop
              ? tr(
                  'লুপ চালু — বাটনে চাপ না দেওয়া পর্যন্ত বারবার বাজবে',
                  'Loop ON — repeats cleanly until acknowledged'
                )
              : tr('লুপ বন্ধ — প্রতিবার একবার মাত্র বাজবে', 'Loop OFF — plays once per alert')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => updateCurrent({ loop: !loop })}
          className={`min-h-[38px] px-4 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
            loop ? 'bg-[#128C7E] text-white' : 'bg-slate-200 text-slate-700'
          }`}
        >
          {loop ? tr('লুপ চালু', 'Loop ON') : tr('একবার', 'Once')}
        </button>
      </div>

      {/* Volume Slider (0.1 to 1.0) */}
      <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`alarm-vol-${activeTab}`}
            className="text-sm font-bold text-[#111B21] flex items-center gap-1.5"
          >
            <Volume2 className="w-4 h-4 text-[#075E54]" />
            {tr('ভলিউম লেভেল', 'Volume Level')}
          </label>
          <span className="text-sm font-extrabold text-[#075E54] tabular-nums">
            {num(Math.round(volume * 100))}%
          </span>
        </div>
        <input
          id={`alarm-vol-${activeTab}`}
          type="range"
          min={0.1}
          max={1.0}
          step={0.05}
          value={volume}
          onChange={(e) => updateCurrent({ volume: Number(e.target.value) })}
          className="w-full accent-[#075E54] cursor-pointer"
        />
        <div className="flex justify-between text-[11px] text-[#54656F] tabular-nums">
          <span>{tr('১০% (মৃদু)', '10% (Soft)')}</span>
          <span>{tr('৫০%', '50%')}</span>
          <span>{tr('১০০% (সর্বোচ্চ)', '100% (Max)')}</span>
        </div>
      </div>

      {/* Built-in 6 Melodious Tones (No Custom Uploads) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-[#111B21]">
            {tr('বিল্ট-ইন ৬টি অ্যালার্ম টোন বাছাই করুন', 'Choose from 6 Built-in Tones')}
          </p>
          <span className="text-[11px] font-semibold text-[#54656F]">
            {tr('কাস্টম আপলোড বন্ধ', 'Built-in only')}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {ALARM_TONES.map((tone) => {
            const selected = toneId === tone.id;
            const playKey = `${activeTab}_${tone.id}`;
            const isPlaying = playingKey === playKey;

            return (
              <div
                key={tone.id}
                onClick={() => updateCurrent({ toneId: tone.id })}
                role="radio"
                aria-checked={selected}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    updateCurrent({ toneId: tone.id });
                  }
                }}
                className={`rounded-2xl border p-3.5 cursor-pointer transition-all flex items-start justify-between gap-2.5 ${
                  selected
                    ? 'bg-[#E8F5E9] border-[#075E54] ring-1 ring-[#075E54]/30'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                        selected
                          ? 'bg-[#075E54] border-[#075E54] text-white'
                          : 'bg-white border-slate-300 text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                    <p className="font-bold text-sm text-[#111B21] truncate">{tone.nameBn}</p>
                  </div>
                  <p className="text-[11px] font-semibold text-[#075E54] pl-6.5 truncate">
                    {tone.nameEn}
                  </p>
                  <p className="text-[11px] text-[#54656F] pl-6.5 leading-snug">
                    {tr(tone.descBn, tone.descEn)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleTestTone(tone.id, playKey);
                  }}
                  aria-label={
                    isPlaying
                      ? tr('থামান', 'Stop preview')
                      : tr(`${tone.nameBn} শুনুন`, `Test ${tone.nameEn}`)
                  }
                  className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 transition-colors ${
                    isPlaying
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-100 hover:bg-[#075E54] hover:text-white text-[#111B21]'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      {tr('থামান', 'Stop')}
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      {tr('শুনুন', 'Test')}
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Save Button */}
      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="w-full min-h-[48px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
      >
        <Save className="w-4 h-4" />
        {saving
          ? tr('সেভ হচ্ছে...', 'Saving...')
          : tr('অ্যালার্ম ও সাউন্ড সেটিংস সেভ করুন', 'Save Alarm & Sound Settings')}
      </button>

      <p className="text-[11px] text-[#54656F] text-center leading-relaxed">
        {tr(
          'সেভ করার সাথে সাথেই অ্যাডমিন ও সব রাইডার অ্যাপে রিয়েলটাইমে নতুন টোন, ভলিউম ও লুপ সেটিং কার্যকর হবে। রাইডাররা কোনো টোন বদলাতে বা আপলোড করতে পারবেন না।',
          'Changes sync immediately via Realtime to Admin & all Rider apps. Riders cannot change or upload custom tones.'
        )}
      </p>
    </div>
  );
};
