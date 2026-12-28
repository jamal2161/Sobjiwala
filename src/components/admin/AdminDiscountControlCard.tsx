import React, { useEffect, useState } from 'react';
import { BellRing, ChevronDown, Clock, Percent, Save } from 'lucide-react';
import type { ShopSettings } from '../../types';
import { buildStoreConfigPayload, supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';

interface AdminDiscountControlCardProps {
  settings: ShopSettings;
  onSettingsChange: (next: ShopSettings) => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  /** When true, timer controls are always open without a collapsible header (used in Profile section). */
  embedded?: boolean;
  /** When collapsible (used in Admin Products), whether timer panel starts expanded. */
  defaultExpanded?: boolean;
}

function toLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const AdminDiscountControlCard: React.FC<AdminDiscountControlCardProps> = ({
  settings,
  onSettingsChange,
  onToast,
  embedded = false,
  defaultExpanded = false,
}) => {
  const { tr } = useLanguage();
  const [expanded, setExpanded] = useState<boolean>(embedded || defaultExpanded);
  const [startInput, setStartInput] = useState(() => toLocalInput(settings.discountStartAt));
  const [endInput, setEndInput] = useState(() => toLocalInput(settings.discountEndAt));
  const [togglingGlobal, setTogglingGlobal] = useState(false);
  const [savingTimer, setSavingTimer] = useState(false);
  const [sendingReminder, setSendingReminder] = useState(false);

  useEffect(() => {
    setStartInput(toLocalInput(settings.discountStartAt));
    setEndInput(toLocalInput(settings.discountEndAt));
  }, [settings.discountStartAt, settings.discountEndAt]);

  const hasTimerSet = Boolean(settings.discountStartAt || settings.discountEndAt);
  const showTimerPanel = embedded || expanded;

  const handleToggleGlobal = async () => {
    setTogglingGlobal(true);
    try {
      const nextEnabled = !settings.discountEnabled;
      const nextSettings: ShopSettings = {
        ...settings,
        discountEnabled: nextEnabled,
      };
      const { error } = await supabase.from('settings').upsert(
        buildStoreConfigPayload({
          discountEnabled: nextSettings.discountEnabled,
          discountStartAt: nextSettings.discountStartAt ?? null,
          discountEndAt: nextSettings.discountEndAt ?? null,
          discountReminderVersion: nextSettings.discountReminderVersion ?? 0,
          shopClosedNotice: nextSettings.shopClosedNotice,
          productDiscounts: nextSettings.productDiscounts,
          quickListEnabled: nextSettings.quickListEnabled,
          autoBasketEnabled: nextSettings.autoBasketEnabled,
          favoritesEnabled: nextSettings.favoritesEnabled,
        })
      );
      if (error) throw error;
      onSettingsChange(nextSettings);
      onToast(
        nextEnabled
          ? tr(
              'গ্লোবাল ডিসকাউন্ট চালু হয়েছে — কাস্টমাররা ছাড় দেখতে পাবেন!',
              'Global discount ON — customers can see discounts!'
            )
          : tr(
              'গ্লোবাল ডিসকাউন্ট বন্ধ করা হয়েছে — সব ছাড় লুকানো আছে।',
              'Global discount OFF — all discounts are hidden.'
            ),
        'info'
      );
    } catch (err) {
      onToast(
        (err as Error)?.message ||
          tr('ডিসকাউন্ট সেটিংস আপডেট করা যায়নি।', 'Could not update discount setting.'),
        'error'
      );
    } finally {
      setTogglingGlobal(false);
    }
  };

  const handleSaveTimer = async () => {
    const startIso = startInput ? new Date(startInput).toISOString() : null;
    const endIso = endInput ? new Date(endInput).toISOString() : null;
    if (startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
      onToast(
        tr(
          'শেষের সময় শুরুর সময়ের পর হতে হবে।',
          'End time must be after start time.'
        ),
        'error'
      );
      return;
    }

    setSavingTimer(true);
    try {
      const nextSettings: ShopSettings = {
        ...settings,
        discountStartAt: startIso,
        discountEndAt: endIso,
      };
      const { error } = await supabase.from('settings').upsert(
        buildStoreConfigPayload({
          discountEnabled: nextSettings.discountEnabled,
          discountStartAt: startIso,
          discountEndAt: endIso,
          discountReminderVersion: nextSettings.discountReminderVersion ?? 0,
          shopClosedNotice: nextSettings.shopClosedNotice,
          productDiscounts: nextSettings.productDiscounts,
          quickListEnabled: nextSettings.quickListEnabled,
          autoBasketEnabled: nextSettings.autoBasketEnabled,
          favoritesEnabled: nextSettings.favoritesEnabled,
        })
      );
      if (error) throw error;
      onSettingsChange(nextSettings);
      onToast(
        startIso || endIso
          ? tr(
              'ডিসকাউন্ট শিডিউল টাইমার সেভ হয়েছে! কাস্টমার অ্যাপে কাউন্টডাউন দেখাবে।',
              'Discount schedule timer saved! Customers will see the countdown.'
            )
          : tr(
              'ডিসকাউন্ট শিডিউল টাইমার মুছে ফেলা হয়েছে।',
              'Discount schedule timer cleared.'
            ),
        'success'
      );
    } catch (err) {
      onToast(
        (err as Error)?.message ||
          tr('টাইমার সেভ করা যায়নি।', 'Could not save discount timer.'),
        'error'
      );
    } finally {
      setSavingTimer(false);
    }
  };

  const handleSendReminder = async () => {
    setSendingReminder(true);
    try {
      const nextVersion = Math.max(1, (settings.discountReminderVersion ?? 0) + 1);
      const startIso = startInput
        ? new Date(startInput).toISOString()
        : settings.discountStartAt ?? null;
      const endIso = endInput
        ? new Date(endInput).toISOString()
        : settings.discountEndAt ?? null;
      const nextSettings: ShopSettings = {
        ...settings,
        discountStartAt: startIso,
        discountEndAt: endIso,
        discountReminderVersion: nextVersion,
      };
      const { error } = await supabase.from('settings').upsert(
        buildStoreConfigPayload({
          discountEnabled: nextSettings.discountEnabled,
          discountStartAt: startIso,
          discountEndAt: endIso,
          discountReminderVersion: nextVersion,
          shopClosedNotice: nextSettings.shopClosedNotice,
          productDiscounts: nextSettings.productDiscounts,
          quickListEnabled: nextSettings.quickListEnabled,
          autoBasketEnabled: nextSettings.autoBasketEnabled,
          favoritesEnabled: nextSettings.favoritesEnabled,
        })
      );
      if (error) throw error;
      onSettingsChange(nextSettings);
      onToast(
        tr(
          'সব কাস্টমারদের ডিসকাউন্ট রিমাইন্ডার পাঠানো হয়েছে!',
          'Discount reminder sent to customers!'
        ),
        'success'
      );
    } catch (error) {
      onToast(
        (error as Error)?.message ||
          tr('রিমাইন্ডার পাঠানো যায়নি।', 'Could not send reminder.'),
        'error'
      );
    } finally {
      setSendingReminder(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border overflow-hidden ${
        embedded
          ? 'border-rose-200/80 bg-white'
          : settings.discountEnabled
          ? 'border-rose-200 bg-rose-50/70'
          : 'border-slate-200 bg-slate-50'
      }`}
    >
      {/* Top Global Discount Toggle Row */}
      <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              settings.discountEnabled
                ? 'bg-rose-600 text-white'
                : 'bg-slate-300 text-slate-600'
            }`}
          >
            <Percent className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#111B21]">
              {tr('গ্লোবাল ডিসকাউন্ট সিস্টেম', 'Global Discount System')}
            </p>
            <p className="text-xs text-[#54656F] leading-snug">
              {settings.discountEnabled
                ? tr(
                    'চালু — কাস্টমাররা ডিসকাউন্টসহ পণ্য দেখতে পাবেন',
                    'ON — customers can see discounts'
                  )
                : tr(
                    'বন্ধ — কাস্টমার অ্যাপে সব ডিসকাউন্ট লুকানো আছে',
                    'OFF — all discount badges are hidden'
                  )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!embedded && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                hasTimerSet
                  ? 'bg-white border-rose-300 text-rose-700'
                  : 'bg-white border-slate-300 text-[#111B21]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>
                {hasTimerSet
                  ? tr('টাইমার চালু', 'Timer Set')
                  : tr('শিডিউল টাইমার', 'Schedule Timer')}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  expanded ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}
          <button
            type="button"
            disabled={togglingGlobal}
            onClick={() => void handleToggleGlobal()}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors disabled:opacity-60 ${
              settings.discountEnabled
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-slate-700 hover:bg-slate-800 text-white'
            }`}
          >
            {settings.discountEnabled ? tr('চালু (ON)', 'ON') : tr('বন্ধ (OFF)', 'OFF')}
          </button>
        </div>
      </div>

      {/* Discount Schedule Timer Panel */}
      {showTimerPanel && (
        <div
          className={`p-3.5 sm:p-4 border-t space-y-3 bg-white ${
            embedded ? 'border-rose-100' : 'border-rose-200/70'
          }`}
        >
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold text-[#111B21] text-sm">
                {tr('ডিসকাউন্ট শিডিউল টাইমার', 'Discount Schedule Timer')}
              </p>
              <p className="text-[11px] text-[#54656F] leading-snug">
                {tr(
                  'শুরু ও শেষের সময় সেট করলে কাস্টমার অ্যাপের সব পেজে কাউন্টডাউন টাইমার দেখাবে।',
                  'Set start and end times to show a live countdown on every Customer App page.'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#111B21]">
                  {tr('শুরুর সময় (Start)', 'Start Time')}
                </label>
                {startInput && (
                  <button
                    type="button"
                    onClick={() => setStartInput('')}
                    className="text-[11px] font-bold text-red-600 hover:underline"
                  >
                    {tr('মুছুন', 'Clear')}
                  </button>
                )}
              </div>
              <input
                type="datetime-local"
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-[#F6F8F7] text-xs font-semibold"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#111B21]">
                  {tr('শেষের সময় (End)', 'End Time')}
                </label>
                {endInput && (
                  <button
                    type="button"
                    onClick={() => setEndInput('')}
                    className="text-[11px] font-bold text-red-600 hover:underline"
                  >
                    {tr('মুছুন', 'Clear')}
                  </button>
                )}
              </div>
              <input
                type="datetime-local"
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-[#F6F8F7] text-xs font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={savingTimer}
              onClick={() => void handleSaveTimer()}
              className="w-full min-h-[42px] rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <Save className="w-4 h-4 shrink-0" />
              {savingTimer
                ? tr('সেভ হচ্ছে...', 'Saving...')
                : tr('টাইমার সেভ করুন', 'Save Timer')}
            </button>

            <button
              type="button"
              disabled={sendingReminder}
              onClick={() => void handleSendReminder()}
              className="w-full min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <BellRing className="w-4 h-4 shrink-0" />
              {sendingReminder
                ? tr('পাঠানো হচ্ছে...', 'Sending...')
                : tr('রিমাইন্ডার পাঠান (চলমান অফার)', 'Send Discount Reminder')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
