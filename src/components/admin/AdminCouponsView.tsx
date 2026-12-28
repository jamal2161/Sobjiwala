import React, { useState } from 'react';
import { ArrowLeft, Plus, Save, TicketPercent, Trash2 } from 'lucide-react';
import type { CouponCode, CouponDiscountType, ShopSettings } from '../../types';
import { buildCouponsPayload, supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';

interface AdminCouponsViewProps {
  settings: ShopSettings;
  onSettingsChange: (next: ShopSettings) => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onBack: () => void;
}

export const AdminCouponsView: React.FC<AdminCouponsViewProps> = ({
  settings,
  onSettingsChange,
  onToast,
  onBack,
}) => {
  const { tr, taka, num } = useLanguage();
  const [coupons, setCoupons] = useState<CouponCode[]>(() =>
    Array.isArray(settings.coupons) ? settings.coupons.map((c) => ({ ...c })) : []
  );
  const [saving, setSaving] = useState(false);

  // Add form state
  const [code, setCode] = useState('');
  const [type, setType] = useState<CouponDiscountType>('fixed');
  const [value, setValue] = useState<number>(50);
  const [minOrder, setMinOrder] = useState<number>(300);
  const [maxDiscount, setMaxDiscount] = useState<number>(0);
  const [expiresAt, setExpiresAt] = useState<string>('');
  const [note, setNote] = useState<string>('');

  const persistCoupons = async (nextList: CouponCode[], successMsg: string) => {
    setSaving(true);
    try {
      const { error } = await supabase.from('settings').upsert(buildCouponsPayload(nextList));
      if (error) throw error;
      setCoupons(nextList);
      onSettingsChange({ ...settings, coupons: nextList });
      onToast(successMsg, 'success');
    } catch (err) {
      onToast((err as Error)?.message || tr('কুপন সেভ করা যায়নি।', 'Could not save coupons.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCoupon = async () => {
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 2) {
      onToast(tr('সঠিক ইংরেজি কুপন কোড লিখুন (যেমন NEW50)।', 'Enter a valid code (e.g. NEW50).'), 'error');
      return;
    }
    if (coupons.some((c) => c.code.toUpperCase() === cleanCode)) {
      onToast(tr('এই কোডটি আগে থেকেই আছে।', 'This coupon code already exists.'), 'error');
      return;
    }
    const cleanVal = Math.max(0, Number(value) || 0);
    if (cleanVal <= 0) {
      onToast(tr('ছাড়ের পরিমাণ ০-এর বেশি হতে হবে।', 'Discount value must be greater than 0.'), 'error');
      return;
    }
    const nextCoupon: CouponCode = {
      id: `cpn_${Date.now()}`,
      code: cleanCode,
      type,
      value: type === 'percent' ? Math.min(95, cleanVal) : cleanVal,
      minOrder: Math.max(0, Number(minOrder) || 0),
      maxDiscount: Math.max(0, Number(maxDiscount) || 0),
      isActive: true,
      expiresAt: expiresAt ? expiresAt : null,
      note: note.trim(),
    };
    await persistCoupons(
      [nextCoupon, ...coupons],
      tr(`কুপন ${cleanCode} যোগ করা হয়েছে!`, `Coupon ${cleanCode} added!`)
    );
    setCode('');
    setNote('');
    setExpiresAt('');
  };

  const handleToggle = async (id: string) => {
    const nextList = coupons.map((c) => (c.id === id ? { ...c, isActive: !c.isActive } : c));
    await persistCoupons(nextList, tr('কুপনের অবস্থা আপডেট হয়েছে।', 'Coupon status updated.'));
  };

  const handleDelete = async (id: string) => {
    const nextList = coupons.filter((c) => c.id !== id);
    await persistCoupons(nextList, tr('কুপন মুছে ফেলা হয়েছে।', 'Coupon deleted.'));
  };

  return (
    <div className="space-y-5 pb-24 animate-fade-in">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={tr('পিছনে যান', 'Go back')}
          className="min-w-[44px] min-h-[44px] rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#111B21] hover:bg-slate-50 shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-[#111B21] leading-snug">
            {tr('কুপন ও প্রোমো কোড', 'Coupons & Promo Codes')}
          </h2>
          <p className="text-xs text-[#54656F]">
            {tr(
              'চেকআউটে কাস্টমার কোড বসালেই সাথে সাথে ছাড় পাবে।',
              'Customers apply these codes at checkout for instant discounts.'
            )}
          </p>
        </div>
      </div>

      {/* Add new coupon */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <TicketPercent className="w-5 h-5 text-[#075E54]" />
          <h3 className="text-base font-bold text-[#111B21]">
            {tr('নতুন কুপন কোড তৈরি করুন', 'Create New Coupon')}
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#111B21]">
              {tr('কুপন কোড (যেমন: NEW50, EID10)', 'Coupon Code (e.g. NEW50)')}
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="NEW50"
              className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm font-bold uppercase tracking-wider"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#111B21]">
              {tr('ছাড়ের ধরন', 'Discount Type')}
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value === 'percent' ? 'percent' : 'fixed')}
              className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 bg-white text-sm font-semibold"
            >
              <option value="fixed">{tr('নির্দিষ্ট টাকা (৳)', 'Fixed Amount (৳)')}</option>
              <option value="percent">{tr('শতাংশ (%)', 'Percentage (%)')}</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#111B21]">
              {type === 'percent'
                ? tr('ছাড়ের হার (%)', 'Discount (%)')
                : tr('ছাড়ের টাকা (৳)', 'Discount (৳)')}
            </label>
            <input
              type="number"
              min={1}
              max={type === 'percent' ? 95 : 100000}
              value={value}
              onChange={(e) => setValue(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm font-bold tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#111B21]">
              {tr('ন্যূনতম বাজার (৳)', 'Minimum Order (৳)')}
            </label>
            <input
              type="number"
              min={0}
              value={minOrder}
              onChange={(e) => setMinOrder(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm font-bold tabular-nums"
            />
          </div>

          {type === 'percent' && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#111B21]">
                {tr('সর্বোচ্চ ছাড় (৳, ০ = সীমা নেই)', 'Max Discount (৳, 0 = none)')}
              </label>
              <input
                type="number"
                min={0}
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm font-bold tabular-nums"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#111B21]">
              {tr('মেয়াদ শেষের তারিখ (ঐচ্ছিক)', 'Expiry Date (optional)')}
            </label>
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm"
            />
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label className="text-xs font-semibold text-[#111B21]">
              {tr('বিবরণ / নোট (ঐচ্ছিক)', 'Note (optional)')}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr('যেমন: প্রথম অর্ডারে ৫০ টাকা ছাড়', 'e.g. ৳50 off on first order')}
              className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleAddCoupon()}
          className="w-full min-h-[48px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          {saving ? tr('সেভ হচ্ছে...', 'Saving...') : tr('কুপন কোড যোগ করুন', 'Add Coupon Code')}
        </button>
      </div>

      {/* Coupons list */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#111B21]">
            {tr(`মোট কুপন (${num(coupons.length)})`, `All Coupons (${num(coupons.length)})`)}
          </h3>
        </div>

        {coupons.length === 0 ? (
          <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-sm text-[#54656F]">
            {tr('এখনও কোনো কুপন কোড তৈরি করা হয়নি।', 'No coupon codes created yet.')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {coupons.map((c) => {
              const expired = c.expiresAt
                ? Date.now() > Date.parse(c.expiresAt) + 86400000 - 1000
                : false;
              return (
                <div
                  key={c.id}
                  className={`bg-white rounded-2xl border p-4 flex items-center justify-between gap-3 ${
                    c.isActive && !expired ? 'border-emerald-200' : 'border-slate-200 opacity-75'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-[#E8F5E9] text-[#075E54] font-extrabold text-sm tracking-wider">
                        {c.code}
                      </span>
                      <span className="text-sm font-bold text-[#111B21] tabular-nums">
                        {c.type === 'percent'
                          ? `${num(c.value)}% ${tr('ছাড়', 'OFF')}`
                          : `${taka(c.value)} ${tr('ছাড়', 'OFF')}`}
                      </span>
                      {expired && (
                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                          {tr('মেয়াদ শেষ', 'Expired')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#54656F] tabular-nums">
                      {c.minOrder > 0
                        ? tr(`ন্যূনতম বাজার: ${taka(c.minOrder)}`, `Min order: ${taka(c.minOrder)}`)
                        : tr('কোনো ন্যূনতম বাজার নেই', 'No min order')}
                      {c.type === 'percent' && c.maxDiscount > 0
                        ? ` · ${tr(`সর্বোচ্চ ${taka(c.maxDiscount)}`, `Max ${taka(c.maxDiscount)}`)}`
                        : ''}
                      {c.expiresAt ? ` · ${tr('মেয়াদ:', 'Exp:')} ${c.expiresAt}` : ''}
                    </p>
                    {c.note && <p className="text-xs text-[#075E54] font-medium">{c.note}</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleToggle(c.id)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-bold ${
                        c.isActive ? 'bg-[#075E54] text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {c.isActive ? tr('চালু', 'ON') : tr('বন্ধ', 'OFF')}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleDelete(c.id)}
                      aria-label={tr('মুছুন', 'Delete')}
                      className="p-2 rounded-xl text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {coupons.length > 0 && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void persistCoupons(coupons, tr('কুপন তালিকা সেভ হয়েছে!', 'Coupons saved!'))}
          className="w-full min-h-[46px] rounded-2xl bg-[#128C7E] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          {tr('সব পরিবর্তন সেভ করুন', 'Save All Changes')}
        </button>
      )}
    </div>
  );
};
