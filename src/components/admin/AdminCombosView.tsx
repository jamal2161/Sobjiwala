import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Package,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Percent,
  Users,
  User,
  ChefHat,
  Check,
  Search,
} from 'lucide-react';
import {
  getProductMarket,
  type ComboItem,
  type ComboPackage,
  type ComboSlug,
  type Product,
  type ShopSettings,
} from '../../types';
import { buildCombosPayload, supabase } from '../../lib/supabase';
import { getComboPricing } from '../../utils/pricing';
import { useLanguage } from '../../context/LanguageContext';

interface AdminCombosViewProps {
  combos: ComboPackage[];
  products: Product[];
  settings: ShopSettings;
  onSaved: (next: ComboPackage[]) => void;
  onBack: () => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const SLUG_STYLE: Record<
  ComboSlug,
  { bg: string; badge: string; icon: React.ComponentType<{ className?: string }> }
> = {
  family: { bg: 'bg-emerald-50 text-emerald-700', badge: 'bg-emerald-100 text-emerald-800', icon: Users },
  bachelor: { bg: 'bg-sky-50 text-sky-700', badge: 'bg-sky-100 text-sky-800', icon: User },
  discount: { bg: 'bg-rose-50 text-rose-700', badge: 'bg-rose-100 text-rose-800', icon: Percent },
  ready_to_cook: { bg: 'bg-teal-50 text-teal-700', badge: 'bg-teal-100 text-teal-800', icon: ChefHat },
};

export const AdminCombosView: React.FC<AdminCombosViewProps> = ({
  combos,
  products,
  settings,
  onSaved,
  onBack,
  onToast,
}) => {
  const { tr, num, taka, unitLabel, productName, isEn } = useLanguage();
  const [drafts, setDrafts] = useState<ComboPackage[]>(() =>
    combos.map((c) => ({ ...c, items: c.items.map((it) => ({ ...it })) }))
  );
  const [editingId, setEditingId] = useState<string | null>(combos[0]?.id ?? null);
  const [itemSearch, setItemSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const activeProducts = useMemo(
    () => products.filter((p) => !p.isHidden),
    [products]
  );

  const filteredPickerProducts = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return activeProducts
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          productName(p.id, p.name).toLowerCase().includes(q)
        );
      })
      .slice(0, 24);
  }, [activeProducts, itemSearch, productName]);

  const updateCombo = (id: string, patch: Partial<ComboPackage>) => {
    setDrafts((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const addProductToCombo = (comboId: string, product: Product) => {
    setDrafts((prev) =>
      prev.map((c) => {
        if (c.id !== comboId) return c;
        const exists = c.items.find((it) => it.productId === product.id);
        if (exists) return c;
        const defaultQty = product.unit === 'kg' ? 1 : 1;
        return {
          ...c,
          items: [...c.items, { productId: product.id, qty: defaultQty }],
        };
      })
    );
  };

  const updateItemQty = (comboId: string, productId: string, qty: number) => {
    const safeQty = Math.max(0.25, Math.min(50, Number(qty) || 1));
    setDrafts((prev) =>
      prev.map((c) => {
        if (c.id !== comboId) return c;
        return {
          ...c,
          items: c.items.map((it) =>
            it.productId === productId ? { ...it, qty: safeQty } : it
          ),
        };
      })
    );
  };

  const removeItemFromCombo = (comboId: string, productId: string) => {
    setDrafts((prev) =>
      prev.map((c) => {
        if (c.id !== comboId) return c;
        return {
          ...c,
          items: c.items.filter((it) => it.productId !== productId),
        };
      })
    );
  };

  const autoFillSample = (combo: ComboPackage) => {
    if (activeProducts.length === 0) {
      onToast(tr('আগে কিছু পণ্য যোগ করুন।', 'Please add some products first.'), 'error');
      return;
    }
    const pick = (predicate: (p: Product) => boolean, limit: number): ComboItem[] =>
      activeProducts
        .filter(predicate)
        .slice(0, limit)
        .map((p) => ({
          productId: p.id,
          qty: p.unit === 'kg' ? (combo.slug === 'family' ? 1 : 0.5) : 1,
        }));

    let items: ComboItem[] = [];
    if (combo.slug === 'ready_to_cook') {
      items = pick((p) => getProductMarket(p) === 'ready_to_cook', 4);
    } else if (combo.slug === 'bachelor') {
      items = pick((p) => getProductMarket(p) === 'veg', 4);
    } else if (combo.slug === 'discount') {
      items = pick((p) => Boolean(settings.productDiscounts?.[p.id]?.enabled), 4);
      if (items.length < 2) items = pick((p) => getProductMarket(p) === 'veg', 4);
    } else {
      items = pick((p) => getProductMarket(p) === 'veg', 5);
    }
    if (items.length === 0) {
      items = activeProducts.slice(0, 4).map((p) => ({ productId: p.id, qty: 1 }));
    }
    updateCombo(combo.id, { items });
    onToast(
      tr('নমুনা পণ্য যুক্ত হয়েছে — সেভ করুন বাটনে চাপ দিন।', 'Sample items added — tap Save to publish.'),
      'info'
    );
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const cleaned: ComboPackage[] = drafts.map((c) => ({
        ...c,
        nameBn: c.nameBn.trim() || 'কম্বো প্যাকেজ',
        nameEn: c.nameEn.trim() || 'Combo Package',
        subtitleBn: c.subtitleBn.trim(),
        subtitleEn: c.subtitleEn.trim(),
        discountMode: 'offer_price',
        overridePrice:
          c.overridePrice && c.overridePrice > 0 ? Math.round(Number(c.overridePrice)) : null,
      }));
      const { error } = await supabase.from('settings').upsert(buildCombosPayload(cleaned));
      if (error) throw error;
      onSaved(cleaned);
      onToast(tr('কম্বো প্যাকেজ সেভ হয়েছে!', 'Combo packages saved!'), 'success');
    } catch (err) {
      onToast(
        (err as Error)?.message || tr('কম্বো সেভ করা যায়নি।', 'Could not save combos.'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pb-20 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label={tr('পিছনে যান', 'Go back')}
            className="min-w-[42px] min-h-[42px] rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#111B21] shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-2xl font-bold text-[#111B21] flex items-center gap-2">
              <Package className="w-5 h-5 text-[#075E54] shrink-0" />
              {tr('কম্বো প্যাকেজ', 'Combo Packages')}
            </h2>
            <p className="text-xs text-[#54656F]">
              {tr(
                'ফ্যামিলি, ব্যাচেলর, ডিসকাউন্ট ও রেডি টু কুক কম্বো সাজান',
                'Manage Family, Bachelor, Discount & Ready to Cook combos'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAll}
          className="min-h-[44px] px-4 rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          {saving ? tr('সেভ হচ্ছে...', 'Saving...') : tr('সব সেভ করুন', 'Save All')}
        </button>
      </div>

      <div className="space-y-3">
        {drafts.map((combo) => {
          const style = SLUG_STYLE[combo.slug] || SLUG_STYLE.family;
          const Icon = style.icon;
          const pricing = getComboPricing(combo, productMap, settings, {
            ignoreArea: true,
            ignoreSchedule: true,
          });
          const isOpen = editingId === combo.id;

          return (
            <div
              key={combo.id}
              className={`bg-white rounded-3xl border overflow-hidden transition-colors ${
                combo.isVisible ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-85'
              }`}
            >
              {/* Combo Header Row */}
              <div className="p-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setEditingId(isOpen ? null : combo.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${style.bg}`}>
                    <Icon className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="font-bold text-[#111B21] text-base leading-snug">
                        {isEn ? combo.nameEn : combo.nameBn}
                      </h3>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                        combo.isVisible ? 'bg-[#E8F5E9] text-[#075E54]' : 'bg-slate-200 text-slate-600'
                      }`}>
                        {combo.isVisible ? tr('দেখাচ্ছে', 'Visible') : tr('লুকানো', 'Hidden')}
                      </span>
                    </div>
                    <p className="text-xs text-[#54656F] tabular-nums mt-0.5 flex flex-wrap items-center gap-x-1.5">
                      <span>{tr(`${num(combo.items.length)}টি পণ্য`, `${num(combo.items.length)} items`)}</span>
                      {pricing.regularTotal > 0 && (
                        <>
                          <span>·</span>
                          {pricing.showStrikethrough && (
                            <span className="line-through text-slate-400">
                              {tr(`${num(pricing.regularTotal)}৳`, `৳${num(pricing.regularTotal)}`)}
                            </span>
                          )}
                          <span className="font-bold text-[#075E54]">
                            {tr(`${num(pricing.comboPrice)}৳`, `৳${num(pricing.comboPrice)}`)}
                          </span>
                        </>
                      )}
                      {pricing.hasExplicitComboDiscount && pricing.discountAmount > 0 && (
                        <span className="font-bold text-rose-700">
                          ({tr(`${num(pricing.discountAmount)}৳ ছাড়`, `৳${num(pricing.discountAmount)} OFF`)})
                        </span>
                      )}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => updateCombo(combo.id, { isVisible: !combo.isVisible })}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 ${
                    combo.isVisible
                      ? 'bg-slate-100 text-[#111B21] hover:bg-slate-200'
                      : 'bg-[#E8F5E9] text-[#075E54]'
                  }`}
                >
                  {combo.isVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  {combo.isVisible ? tr('লুকান', 'Hide') : tr('দেখান', 'Show')}
                </button>
              </div>

              {/* Expanded Editor */}
              {isOpen && (
                <div className="px-4 pb-5 pt-3 border-t border-slate-100 bg-[#FAFBFB] space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111B21]">
                        {tr('কম্বোর নাম (বাংলা)', 'Combo Name (Bangla)')}
                      </label>
                      <input
                        type="text"
                        value={combo.nameBn}
                        onChange={(e) => updateCombo(combo.id, { nameBn: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111B21]">
                        {tr('কম্বোর নাম (English)', 'Combo Name (English)')}
                      </label>
                      <input
                        type="text"
                        value={combo.nameEn}
                        onChange={(e) => updateCombo(combo.id, { nameEn: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111B21]">
                        {tr('সংক্ষিপ্ত বিবরণ (বাংলা)', 'Subtitle (Bangla)')}
                      </label>
                      <input
                        type="text"
                        value={combo.subtitleBn}
                        onChange={(e) => updateCombo(combo.id, { subtitleBn: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111B21]">
                        {tr('সংক্ষিপ্ত বিবরণ (English)', 'Subtitle (English)')}
                      </label>
                      <input
                        type="text"
                        value={combo.subtitleEn}
                        onChange={(e) => updateCombo(combo.id, { subtitleEn: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 bg-white text-sm"
                      />
                    </div>
                  </div>

                  {/* Special Combo Price (fixed discounted comboPrice) */}
                  <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-[#111B21]">
                          {tr('কম্বোর দাম / ডিসকাউন্ট দাম', 'Fixed Combo / Discount Price')}
                        </p>
                        <p className="text-xs text-[#54656F] tabular-nums">
                          {tr(
                            `বাজার মূল্য (সকল পণ্যের মোট): ${num(pricing.regularTotal)}৳`,
                            `Regular Total (all items): ৳${num(pricing.regularTotal)}`
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateCombo(combo.id, {
                            discountEnabled: !combo.discountEnabled,
                            discountMode: 'offer_price',
                          })
                        }
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                          combo.discountEnabled
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {combo.discountEnabled ? tr('চালু', 'ON') : tr('বন্ধ', 'OFF')}
                      </button>
                    </div>
                    {combo.discountEnabled && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#54656F] block">
                              {tr('কম্বোর দাম / ডিসকাউন্ট দাম (৳)', 'Combo Price (৳)')}
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={combo.overridePrice ?? ''}
                              onChange={(e) =>
                                updateCombo(combo.id, {
                                  discountMode: 'offer_price',
                                  overridePrice: e.target.value ? Number(e.target.value) : null,
                                })
                              }
                              placeholder={tr('যেমন: 500', 'e.g. 500')}
                              className="w-44 min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm font-bold tabular-nums"
                            />
                          </div>
                          {pricing.hasExplicitComboDiscount && (
                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold bg-rose-50 border border-rose-200/80 px-3 py-2 rounded-xl tabular-nums">
                              <span className="text-[#54656F]">
                                {tr('বাজার মূল্য:', 'Regular:')}{' '}
                                <span className="line-through text-slate-400">
                                  {tr(`${num(pricing.regularTotal)}৳`, `৳${num(pricing.regularTotal)}`)}
                                </span>
                              </span>
                              <span className="text-[#075E54] text-sm font-extrabold">
                                {tr('কম্বোর দাম:', 'Combo:')}{' '}
                                {tr(`${num(pricing.comboPrice)}৳`, `৳${num(pricing.comboPrice)}`)}
                              </span>
                              <span className={`px-2 py-0.5 rounded-md font-bold ${
                                pricing.savingsAmount > 0
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-amber-100 text-amber-800'
                              }`}>
                                {tr(
                                  `${num(pricing.savingsAmount)}৳ ছাড়`,
                                  `৳${num(pricing.savingsAmount)} OFF`
                                )}
                              </span>
                            </div>
                          )}
                        </div>
                        <p className="text-[11px] text-[#54656F] leading-snug">
                          {tr(
                            'হিসাব: মোট ছাড় = বাজার মূল্য − কম্বোর দাম। যেমন সব পণ্যের মোট ৬০০৳ আর কম্বোর দাম ৫০০৳ দিলে স্বয়ংক্রিয়ভাবে ১০০৳ ছাড় দেখাবে।',
                            'Formula: Total Discount = Regular Total − Combo Price. Example: ৳600 regular − ৳500 combo = ৳100 OFF.'
                          )}
                        </p>
                        {pricing.hasExplicitComboDiscount &&
                          pricing.comboPrice >= pricing.regularTotal && (
                            <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
                              {tr(
                                'নোট: কম্বোর দামটি বাজার মূল্যের চেয়ে কম নয়, তাই এখন কোনো ছাড় নেই (০৳ ছাড়)।',
                                'Note: Combo price is not below the regular items total, so discount is ৳0.'
                              )}
                            </p>
                          )}
                      </div>
                    )}
                  </div>

                  {/* Included Items List */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-[#111B21]">
                        {tr('কম্বোতে থাকা পণ্যসমূহ', 'Included Products')} ({num(combo.items.length)})
                      </h4>
                      <button
                        type="button"
                        onClick={() => autoFillSample(combo)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#E8F5E9] text-[#075E54] text-xs font-bold flex items-center gap-1"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {tr('নমুনা পণ্য বসান', 'Auto-fill Samples')}
                      </button>
                    </div>

                    {combo.items.length === 0 ? (
                      <p className="text-xs text-[#54656F] bg-white border border-dashed border-slate-300 rounded-2xl p-4 text-center">
                        {tr(
                          'এখনও কোনো পণ্য যোগ করা হয়নি। নিচের তালিকা থেকে পণ্য যোগ করুন।',
                          'No items yet. Pick products from the list below.'
                        )}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {combo.items.map((it) => {
                          const p = productMap.get(it.productId);
                          if (!p) return null;
                          const display = productName(p.id, p.name);
                          return (
                            <div
                              key={it.productId}
                              className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-bold text-[#111B21] truncate">{display}</p>
                                <p className="text-[11px] text-[#54656F] tabular-nums">
                                  {taka(p.price)}/{unitLabel(p.unit)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="number"
                                  step={p.unit === 'kg' ? '0.25' : '1'}
                                  min={p.unit === 'kg' ? 0.25 : 1}
                                  value={it.qty}
                                  onChange={(e) =>
                                    updateItemQty(combo.id, it.productId, Number(e.target.value))
                                  }
                                  className="w-20 min-h-[38px] px-2.5 rounded-xl border border-slate-300 text-sm font-bold text-center tabular-nums"
                                />
                                <span className="text-xs font-semibold text-[#54656F] w-10">
                                  {unitLabel(p.unit)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeItemFromCombo(combo.id, it.productId)}
                                  className="w-9 h-9 rounded-xl bg-red-50 text-red-700 flex items-center justify-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Product Picker */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5">
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#54656F] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={itemSearch}
                          onChange={(e) => setItemSearch(e.target.value)}
                          placeholder={tr('কম্বোতে পণ্য খুঁজুন ও যোগ করুন...', 'Search products to add...')}
                          className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 bg-[#F6F8F7] text-sm"
                        />
                      </div>
                      <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {filteredPickerProducts.map((p) => {
                          const already = combo.items.some((it) => it.productId === p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={already}
                              onClick={() => addProductToCombo(combo.id, p)}
                              className={`min-h-[40px] px-3 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                                already
                                  ? 'bg-[#E8F5E9] border-[#128C7E]/30 text-[#075E54]'
                                  : 'bg-white border-slate-200 hover:bg-[#F6F8F7] text-[#111B21]'
                              }`}
                            >
                              <span className="truncate">{productName(p.id, p.name)}</span>
                              {already ? (
                                <Check className="w-4 h-4 shrink-0" />
                              ) : (
                                <Plus className="w-4 h-4 shrink-0 text-[#075E54]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={handleSaveAll}
        className="w-full min-h-[50px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60"
      >
        <Save className="w-5 h-5" />
        {saving ? tr('সেভ হচ্ছে...', 'Saving...') : tr('সব কম্বো পরিবর্তন সেভ করুন', 'Save All Combo Changes')}
      </button>
    </div>
  );
};
