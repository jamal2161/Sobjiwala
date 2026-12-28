import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarSync,
  Check,
  ChevronDown,
  ChevronUp,
  LocateFixed,
  MapPin,
  Minus,
  Pause,
  Play,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import {
  MARKET_MAP,
  MARKETS,
  getProductMarket,
  type AutoBasket,
  type AutoBasketFrequency,
  type AutoBasketItem,
  type CartItem,
  type MarketKey,
  type Product,
  type SavedAddress,
  type VegUnit,
} from '../../types';
import { mapAutoBasketRow, supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useLanguage, getEnglishMarketLabel, getEnglishProductName } from '../../context/LanguageContext';
import { matchesMultilingualSearch } from '../../utils/search';
import { VegVisual } from '../VegVisual';
import { DEFAULT_LAT, DEFAULT_LNG, LocationMap } from '../LocationMap';

interface CustomerAutoBasketViewProps {
  products: Product[];
  cart: CartItem[];
  addresses: SavedAddress[];
  onLoadBasketToCart: (items: AutoBasketItem[]) => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onBack: () => void;
}

const LOCAL_KEY_PREFIX = 'sobjiwala_auto_baskets_local_';

function getStepForUnit(unit: VegUnit): number {
  if (unit === 'kg') return 0.5;
  return 1;
}

function getPresetsForUnit(unit: VegUnit): number[] {
  if (unit === 'kg') return [0.5, 1, 2];
  return [1, 2, 3];
}

export const CustomerAutoBasketView: React.FC<CustomerAutoBasketViewProps> = ({
  products,
  cart,
  addresses,
  onLoadBasketToCart,
  onToast,
  onBack,
}) => {
  const { firebaseUser, profile } = useAuth();
  const { tr, qty, num, taka, unitLabel, productName, marketLabel, isEn } = useLanguage();
  const uid = firebaseUser?.id || '';

  const [baskets, setBaskets] = useState<AutoBasket[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const defaultAddrObj = addresses.find((a) => a.isDefault) || addresses[0];
  const [title, setTitle] = useState('সাপ্তাহিক ফ্যামিলি বাজার');
  const [frequency, setFrequency] = useState<AutoBasketFrequency>('weekly');
  const [dayLabel, setDayLabel] = useState('প্রতি শুক্রবার');
  const [preferredTime, setPreferredTime] = useState('সকাল ৮:০০ – ১০:০০');
  const [addressText, setAddressText] = useState(defaultAddrObj?.addressText || '');
  const [lat, setLat] = useState<number | null>(defaultAddrObj?.lat ?? null);
  const [lng, setLng] = useState<number | null>(defaultAddrObj?.lng ?? null);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [draftItems, setDraftItems] = useState<AutoBasketItem[]>([]);

  // Visual product picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMarket, setPickerMarket] = useState<'all' | MarketKey>('all');
  const [pickerSearch, setPickerSearch] = useState('');

  const saveLocal = (list: AutoBasket[]) => {
    try {
      window.localStorage.setItem(LOCAL_KEY_PREFIX + uid, JSON.stringify(list));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const load = async () => {
      if (!uid) {
        setLoading(false);
        return;
      }
      try {
        const { data, error } = await supabase
          .from('auto_baskets')
          .select('*')
          .eq('user_id', uid)
          .order('created_at', { ascending: false });
        if (!error && data) {
          const mapped = data.map((r) => mapAutoBasketRow(r as Record<string, unknown>));
          setBaskets(mapped);
          saveLocal(mapped);
          setLoading(false);
          return;
        }
      } catch {
        // fallback below
      }
      try {
        const raw = window.localStorage.getItem(LOCAL_KEY_PREFIX + uid);
        if (raw) setBaskets(JSON.parse(raw) as AutoBasket[]);
      } catch {
        // ignore
      }
      setLoading(false);
    };
    void load();
  }, [uid]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const draftQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    draftItems.forEach((it) => map.set(it.productId, it.qty));
    return map;
  }, [draftItems]);

  const availableProducts = useMemo(() => {
    return products.filter((p) => !p.isHidden);
  }, [products]);

  const marketCounts = useMemo(() => {
    const counts: Record<'all' | MarketKey, number> = {
      all: availableProducts.length,
      veg: 0,
      fish: 0,
      meat: 0,
      fruit: 0,
      ready_to_cook: 0,
    };
    availableProducts.forEach((p) => {
      counts[getProductMarket(p)] += 1;
    });
    return counts;
  }, [availableProducts]);

  const filteredPickerProducts = useMemo(() => {
    const q = pickerSearch.trim();
    return availableProducts
      .filter((p) => (pickerMarket === 'all' ? true : getProductMarket(p) === pickerMarket))
      .filter((p) => {
        if (!q) return true;
        const mk = getProductMarket(p);
        return matchesMultilingualSearch(
          q,
          p,
          mk,
          getEnglishProductName(p.id, p.name),
          getEnglishMarketLabel(mk)
        );
      });
  }, [availableProducts, pickerMarket, pickerSearch]);

  const setDraftItemQty = (prod: Product, nextQty: number) => {
    const rounded = Math.round(nextQty * 100) / 100;
    if (rounded <= 0) {
      setDraftItems((prev) => prev.filter((it) => it.productId !== prod.id));
      return;
    }
    const min = prod.minOrder && prod.minOrder > 0 ? prod.minOrder : prod.unit === 'kg' ? 0.25 : 1;
    const cleanQty = Math.max(min, rounded);
    setDraftItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, qty: cleanQty } : it));
      }
      return [...prev, { productId: prod.id, name: prod.name, unit: prod.unit, qty: cleanQty }];
    });
  };

  const adjustDraftQty = (productId: string, delta: number) => {
    const prod = productMap.get(productId);
    if (!prod) {
      setDraftItems((prev) =>
        prev
          .map((it) =>
            it.productId === productId
              ? { ...it, qty: Math.round((it.qty + delta) * 100) / 100 }
              : it
          )
          .filter((it) => it.qty > 0)
      );
      return;
    }
    const current = draftQtyMap.get(productId) || 0;
    const next = Math.round((current + delta) * 100) / 100;
    if (next <= 0) {
      setDraftItems((prev) => prev.filter((it) => it.productId !== productId));
    } else {
      setDraftItemQty(prod, next);
    }
  };

  const reverseGeocode = async (newLat: number, newLng: number): Promise<string | undefined> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${newLat}&lon=${newLng}&accept-language=${isEn ? 'en,bn' : 'bn,en'}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!res.ok) return undefined;
      const data = await res.json();
      return typeof data?.display_name === 'string'
        ? data.display_name.split(',').slice(0, 4).join(', ')
        : undefined;
    } catch {
      return undefined;
    }
  };

  const handleUseGps = () => {
    setGpsStatus('');
    if (!navigator.geolocation) {
      setGpsStatus(
        tr(
          'আপনার ডিভাইসে GPS সাপোর্ট নেই। অনুগ্রহ করে নিচে হাতে ঠিকানা লিখুন।',
          'GPS is not supported on this device. Please type your address manually.'
        )
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const newLat = Number(pos.coords.latitude.toFixed(6));
        const newLng = Number(pos.coords.longitude.toFixed(6));
        setLat(newLat);
        setLng(newLng);
        const addr = await reverseGeocode(newLat, newLng);
        if (addr) {
          setAddressText(addr);
        }
        setGpsStatus(
          addr
            ? tr('GPS থেকে ঠিকানা পাওয়া গেছে! চাইলে এডিট করতে পারেন।', 'Address detected from GPS!')
            : tr('GPS পিন সেট হয়েছে! নিচে বাসা/রোড নম্বর লিখে দিন।', 'GPS pin saved! Add house/road below.')
        );
        setLocatingGps(false);
        setShowMapPicker(true);
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus(
            tr(
              'লোকেশন অনুমতি দেওয়া হয়নি। GPS চালু করুন বা হাতে ঠিকানা লিখুন।',
              'Location permission denied. Enable GPS or type address manually.'
            )
          );
        } else {
          setGpsStatus(
            tr(
              'GPS চালু নেই বা সিগন্যাল পাওয়া যায়নি। ম্যাপে পিন দিন বা হাতে লিখুন।',
              'GPS unavailable. Pin on map or type manually.'
            )
          );
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  };

  const handleUseCurrentCart = () => {
    if (cart.length === 0) {
      onToast(tr('আপনার কার্ট এখন খালি।', 'Your cart is empty.'), 'info');
      return;
    }
    setDraftItems(
      cart.map((c) => ({
        productId: c.productId,
        name: c.name,
        unit: c.unit,
        qty: c.qty,
        prepNote: c.prepNote,
      }))
    );
    setShowCreate(true);
    setPickerOpen(false);
  };

  const handleCreateBasket = async () => {
    if (!uid) return;
    if (draftItems.length === 0) {
      onToast(tr('কমপক্ষে ১টি পণ্য যোগ করুন।', 'Add at least 1 product.'), 'error');
      return;
    }
    const nowIso = new Date().toISOString();
    const record: AutoBasket = {
      id: `ab_${Date.now()}`,
      userId: uid,
      customerName: profile?.name || 'কাস্টমার',
      customerPhone: profile?.phone || '',
      title: title.trim() || tr('অটো বাজার', 'Auto Basket'),
      frequency,
      dayLabel: dayLabel.trim(),
      preferredTime: preferredTime.trim(),
      addressText:
        lat !== null && lng !== null && !addressText.includes('maps.google')
          ? `${addressText.trim()} (GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)})`.trim()
          : addressText.trim(),
      items: draftItems,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextList = [record, ...baskets];
    setBaskets(nextList);
    saveLocal(nextList);

    try {
      await supabase.from('auto_baskets').insert({
        id: record.id,
        user_id: record.userId,
        customer_name: record.customerName,
        customer_phone: record.customerPhone,
        title: record.title,
        frequency: record.frequency,
        day_label: record.dayLabel,
        preferred_time: record.preferredTime,
        address_text: record.addressText,
        items: record.items,
        is_active: true,
      });
    } catch {
      // localStorage already saved
    }

    setShowCreate(false);
    setPickerOpen(false);
    setDraftItems([]);
    onToast(tr('অটো বাজার সেভ হয়েছে!', 'Auto-basket saved!'), 'success');
  };

  const handleToggleActive = async (basket: AutoBasket) => {
    const nextActive = !basket.isActive;
    const nextList = baskets.map((b) => (b.id === basket.id ? { ...b, isActive: nextActive } : b));
    setBaskets(nextList);
    saveLocal(nextList);
    try {
      await supabase
        .from('auto_baskets')
        .update({ is_active: nextActive, updated_at: new Date().toISOString() })
        .eq('id', basket.id);
    } catch {
      // ignore
    }
    onToast(
      nextActive
        ? tr('অটো বাজার চালু করা হয়েছে।', 'Auto-basket resumed.')
        : tr('অটো বাজার বিরতিতে রাখা হয়েছে।', 'Auto-basket paused.'),
      'info'
    );
  };

  const handleDelete = async (id: string) => {
    const nextList = baskets.filter((b) => b.id !== id);
    setBaskets(nextList);
    saveLocal(nextList);
    try {
      await supabase.from('auto_baskets').delete().eq('id', id);
    } catch {
      // ignore
    }
    onToast(tr('অটো বাজার মুছে ফেলা হয়েছে।', 'Auto-basket deleted.'), 'info');
  };

  const freqLabel = (f: AutoBasketFrequency) =>
    f === 'daily'
      ? tr('দৈনিক', 'Daily')
      : f === 'monthly'
      ? tr('মাসিক', 'Monthly')
      : tr('সাপ্তাহিক', 'Weekly');

  return (
    <div className="space-y-5 pb-28 animate-fade-in">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={tr('পিছনে যান', 'Go back')}
            className="min-w-[44px] min-h-[44px] rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#111B21] hover:bg-slate-50 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-[#111B21] truncate">
              {tr('সাপ্তাহিক ও মাসিক অটো বাজার', 'Auto-Basket Subscriptions')}
            </h2>
            <p className="text-xs text-[#54656F]">
              {tr(
                'নিয়মিত বাজারের তালিকা একবার সেভ করে রাখুন।',
                'Save your recurring grocery baskets once.'
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setShowCreate((v) => {
              const next = !v;
              if (next && draftItems.length === 0) setPickerOpen(true);
              return next;
            });
          }}
          className="min-h-[46px] rounded-2xl bg-[#075E54] text-white font-bold text-sm flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          {tr('নতুন অটো বাজার তৈরি করুন', 'Create New Auto-Basket')}
        </button>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={handleUseCurrentCart}
            className="min-h-[46px] rounded-2xl bg-[#E8F5E9] border border-[#075E54]/25 text-[#075E54] font-bold text-sm flex items-center justify-center gap-2"
          >
            <ShoppingCart className="w-4 h-4" />
            {tr(`বর্তমান কার্ট থেকে সেভ (${num(cart.length)})`, `Save From Cart (${num(cart.length)})`)}
          </button>
        )}
      </div>

      {showCreate && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <h3 className="text-base font-bold text-[#111B21]">
            {tr('নতুন অটো বাজার সেটআপ', 'Setup Auto-Basket')}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#111B21]">
                {tr('তালিকার নাম', 'Basket Title')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-2xl border border-slate-300 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#111B21]">
                {tr('কতদিন পর পর?', 'Frequency')}
              </label>
              <select
                value={frequency}
                onChange={(e) => {
                  const val = e.target.value as AutoBasketFrequency;
                  setFrequency(val);
                  if (val === 'daily') setDayLabel('প্রতিদিন');
                  else if (val === 'weekly') setDayLabel('প্রতি শুক্রবার');
                  else setDayLabel('মাসের ১ তারিখ');
                }}
                className="w-full min-h-[42px] px-3.5 rounded-2xl border border-slate-300 bg-white text-sm font-semibold"
              >
                <option value="daily">{tr('দৈনিক (প্রতিদিন)', 'Daily')}</option>
                <option value="weekly">{tr('সাপ্তাহিক (প্রতি সপ্তাহে)', 'Weekly')}</option>
                <option value="monthly">{tr('মাসিক (প্রতি মাসে)', 'Monthly')}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#111B21]">
                {tr('দিন / তারিখ', 'Day / Date')}
              </label>
              <input
                type="text"
                value={dayLabel}
                onChange={(e) => setDayLabel(e.target.value)}
                placeholder={tr('যেমন: প্রতি শুক্রবার', 'e.g. Every Friday')}
                className="w-full min-h-[42px] px-3.5 rounded-2xl border border-slate-300 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#111B21]">
                {tr('সময়', 'Preferred Time')}
              </label>
              <input
                type="text"
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-2xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#111B21]">
                {tr('ডেলিভারি ঠিকানা (GPS বা হাতে লিখুন)', 'Delivery Address (GPS or manual)')}
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUseGps}
                  disabled={locatingGps}
                  className="min-h-[32px] px-2.5 rounded-xl bg-[#075E54] text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-60"
                >
                  <LocateFixed className={`w-3.5 h-3.5 ${locatingGps ? 'animate-spin' : ''}`} />
                  {locatingGps ? tr('GPS খুঁজছি...', 'Locating...') : tr('GPS চালু করুন', 'Use GPS')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMapPicker((v) => !v)}
                  className="min-h-[32px] px-2.5 rounded-xl bg-[#E8F5E9] text-[#075E54] text-[11px] font-bold flex items-center gap-1"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  {showMapPicker ? tr('ম্যাপ বন্ধ', 'Hide Map') : tr('ম্যাপ', 'Map')}
                </button>
              </div>
            </div>

            {addresses.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setAddressText(addr.addressText);
                      if (addr.lat && addr.lng) {
                        setLat(addr.lat);
                        setLng(addr.lng);
                      }
                      setGpsStatus('');
                    }}
                    className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-[#E8F5E9] text-[#111B21] text-[11px] font-semibold whitespace-nowrap shrink-0"
                  >
                    {addr.label || tr('সেভড ঠিকানা', 'Saved')}
                  </button>
                ))}
              </div>
            )}

            <input
              type="text"
              value={addressText}
              onChange={(e) => setAddressText(e.target.value)}
              placeholder={tr('বাসা, রোড, এলাকা লিখুন অথবা GPS চাপুন...', 'Type address or use GPS...')}
              className="w-full min-h-[42px] px-3.5 rounded-2xl border border-slate-300 text-sm focus:border-[#128C7E]"
            />

            {gpsStatus && (
              <p className="text-[11px] font-medium text-[#075E54] bg-[#E8F5E9]/70 rounded-xl px-3 py-1.5">
                {gpsStatus}
              </p>
            )}

            {lat !== null && lng !== null && (
              <p className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 tabular-nums">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                {tr('GPS পিন যুক্ত হয়েছে:', 'GPS pin attached:')} {lat.toFixed(5)}, {lng.toFixed(5)}
              </p>
            )}

            {showMapPicker && (
              <div className="rounded-2xl overflow-hidden border border-slate-200">
                <LocationMap
                  lat={lat ?? DEFAULT_LAT}
                  lng={lng ?? DEFAULT_LNG}
                  heightClass="h-48"
                  enableSearch
                  onLocationChange={(newLat, newLng, suggested) => {
                    setLat(newLat);
                    setLng(newLng);
                    if (suggested) setAddressText(suggested);
                  }}
                />
              </div>
            )}
          </div>

          {/* Selected items list */}
          {draftItems.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#075E54]">
                  {tr(
                    `নির্বাচিত পণ্য (${num(draftItems.length)}টি)`,
                    `Selected items (${num(draftItems.length)})`
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setDraftItems([])}
                  className="text-[11px] font-semibold text-red-600 hover:underline"
                >
                  {tr('সব মুছুন', 'Clear all')}
                </button>
              </div>
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                {draftItems.map((it) => {
                  const prod = productMap.get(it.productId);
                  const step = getStepForUnit(it.unit);
                  return (
                    <div
                      key={it.productId}
                      className="flex items-center gap-2.5 p-2 rounded-2xl bg-[#F4FBF6] border border-[#075E54]/15"
                    >
                      <div className="w-11 h-11 rounded-xl overflow-hidden bg-white shrink-0 border border-slate-200/80">
                        <VegVisual
                          imageUrl={prod?.imageUrl}
                          iconKey={prod?.iconKey}
                          name={it.name}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#111B21] truncate">
                          {productName(it.productId, it.name)}
                        </p>
                        {prod && (
                          <p className="text-[11px] text-[#54656F] tabular-nums">
                            {taka(prod.price)}/{unitLabel(prod.unit)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustDraftQty(it.productId, -step)}
                          aria-label={tr('কমান', 'Decrease')}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-[#075E54] flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="min-w-[54px] text-center text-xs font-bold text-[#075E54] tabular-nums">
                          {qty(it.qty, it.unit)}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustDraftQty(it.productId, step)}
                          aria-label={tr('বাড়ান', 'Increase')}
                          className="w-7 h-7 rounded-lg bg-[#075E54] text-white flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Direct Visual Product Picker Toggle */}
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className={`w-full min-h-[48px] px-4 rounded-2xl border font-bold text-sm flex items-center justify-between transition-colors ${
                pickerOpen
                  ? 'bg-[#075E54] text-white border-[#075E54]'
                  : 'bg-[#E8F5E9] text-[#075E54] border-[#075E54]/30 hover:bg-[#DCF8C6]'
              }`}
            >
              <span className="flex items-center gap-2">
                <Plus className="w-4 h-4" />
                {tr('পণ্য যোগ করুন', 'Add Products')}
                {draftItems.length > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                      pickerOpen ? 'bg-white/20 text-white' : 'bg-[#075E54] text-white'
                    }`}
                  >
                    {num(draftItems.length)}
                  </span>
                )}
              </span>
              {pickerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {pickerOpen && (
              <div className="rounded-2xl border border-slate-200 bg-[#FAFBFB] p-3 space-y-3">
                {/* Search inside picker */}
                <div className="relative">
                  <Search className="w-4 h-4 text-[#54656F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder={tr('পণ্য খুঁজুন (বাংলা / English)...', 'Search products...')}
                    className="w-full min-h-[40px] pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs focus:border-[#128C7E]"
                  />
                  {pickerSearch && (
                    <button
                      type="button"
                      onClick={() => setPickerSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Market tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setPickerMarket('all')}
                    className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                      pickerMarket === 'all'
                        ? 'bg-[#075E54] text-white border-[#075E54]'
                        : 'bg-white text-[#54656F] border-slate-200'
                    }`}
                  >
                    {tr('সব বাজার', 'All')} ({num(marketCounts.all)})
                  </button>
                  {MARKETS.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setPickerMarket(m.key)}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                        pickerMarket === m.key
                          ? `${m.chipBg} border-transparent`
                          : 'bg-white text-[#54656F] border-slate-200'
                      }`}
                    >
                      {marketLabel(m.key)} ({num(marketCounts[m.key])})
                    </button>
                  ))}
                </div>

                {/* Visual Product Cards Grid */}
                {filteredPickerProducts.length === 0 ? (
                  <p className="text-center text-xs text-[#54656F] py-6">
                    {tr('কোনো পণ্য পাওয়া যায়নি।', 'No products found.')}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-0.5">
                    {filteredPickerProducts.map((prod) => {
                      const selectedQty = draftQtyMap.get(prod.id) || 0;
                      const step = getStepForUnit(prod.unit);
                      const presets = getPresetsForUnit(prod.unit);
                      const mk = getProductMarket(prod);
                      const displayName = productName(prod.id, prod.name);

                      return (
                        <div
                          key={prod.id}
                          className={`rounded-2xl bg-white border overflow-hidden flex flex-col transition-all ${
                            selectedQty > 0
                              ? 'border-[#075E54] ring-1 ring-[#075E54]/30 shadow-sm'
                              : 'border-slate-200'
                          }`}
                        >
                          <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                            <VegVisual
                              imageUrl={prod.imageUrl}
                              iconKey={prod.iconKey}
                              name={displayName}
                              className="w-full h-full"
                            />
                            {selectedQty > 0 && (
                              <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-lg bg-[#075E54] text-white text-[10px] font-bold flex items-center gap-0.5 shadow-sm tabular-nums">
                                <Check className="w-2.5 h-2.5" />
                                {qty(selectedQty, prod.unit)}
                              </span>
                            )}
                          </div>

                          <div className="p-2 flex-1 flex flex-col justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <p className={`text-[9.5px] font-semibold leading-tight ${MARKET_MAP[mk].accentText}`}>
                                {marketLabel(mk)}
                              </p>
                              <p className="text-xs font-bold text-[#111B21] leading-snug line-clamp-2 break-words">
                                {displayName}
                              </p>
                              <p className="text-[11px] font-bold text-[#075E54] tabular-nums">
                                {taka(prod.price)}
                                <span className="font-medium text-[#54656F]">/{unitLabel(prod.unit)}</span>
                              </p>
                            </div>

                            {/* Quick qty preset buttons */}
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-3 gap-1">
                                {presets.map((val) => {
                                  const isPicked = Math.abs(selectedQty - val) < 0.001;
                                  return (
                                    <button
                                      key={val}
                                      type="button"
                                      onClick={() => setDraftItemQty(prod, val)}
                                      className={`min-h-[26px] rounded-lg text-[10px] font-bold tabular-nums border transition-colors ${
                                        isPicked
                                          ? 'bg-[#075E54] text-white border-[#075E54]'
                                          : 'bg-[#F6F8F7] text-[#111B21] border-slate-200 hover:border-[#128C7E]'
                                      }`}
                                    >
                                      {qty(val, prod.unit)}
                                    </button>
                                  );
                                })}
                              </div>

                              {selectedQty > 0 ? (
                                <div className="flex items-center justify-between gap-1 bg-[#E8F5E9] rounded-xl p-0.5 border border-[#075E54]/20">
                                  <button
                                    type="button"
                                    onClick={() => adjustDraftQty(prod.id, -step)}
                                    className="w-7 h-7 rounded-lg bg-white text-[#075E54] flex items-center justify-center shadow-xs"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="text-[11px] font-bold text-[#075E54] tabular-nums">
                                    {qty(selectedQty, prod.unit)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => adjustDraftQty(prod.id, step)}
                                    className="w-7 h-7 rounded-lg bg-[#075E54] text-white flex items-center justify-center shadow-xs"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setDraftItemQty(prod, prod.unit === 'kg' ? 1 : prod.minOrder || 1)}
                                  className="w-full min-h-[30px] rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white text-[11px] font-bold flex items-center justify-center gap-1"
                                >
                                  <Plus className="w-3 h-3" />
                                  {tr('যোগ করুন', 'Add')}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleCreateBasket()}
            className="w-full min-h-[48px] rounded-2xl bg-[#075E54] text-white font-bold text-sm"
          >
            {tr('অটো বাজার সেভ করুন', 'Save Auto-Basket')}
          </button>
        </div>
      )}

      {!loading && baskets.length === 0 && !showCreate && (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center space-y-2">
          <CalendarSync className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-[#111B21]">
            {tr('এখনও কোনো অটো বাজার সেভ করা নেই।', 'No auto-baskets saved yet.')}
          </p>
          <p className="text-xs text-[#54656F]">
            {tr(
              'উপরের বাটনে ট্যাপ করে আপনার সাপ্তাহিক বা মাসিক বাজার সেট করুন।',
              'Tap above to create your weekly or monthly basket.'
            )}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {baskets.map((b) => (
          <div key={b.id} className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="font-bold text-[#111B21] text-base">{b.title}</h4>
                <p className="text-xs text-[#54656F]">
                  {freqLabel(b.frequency)}
                  {b.dayLabel ? ` · ${b.dayLabel}` : ''}
                  {b.preferredTime ? ` · ${b.preferredTime}` : ''}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  b.isActive ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {b.isActive ? tr('চালু', 'Active') : tr('বিরতি', 'Paused')}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {b.items.map((it, idx) => (
                <span
                  key={`${it.productId}_${idx}`}
                  className="px-2.5 py-1 rounded-xl bg-[#F6F8F7] text-[#111B21] text-xs font-medium tabular-nums"
                >
                  {it.name} ({qty(it.qty, it.unit)})
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onLoadBasketToCart(b.items)}
                className="flex-1 min-h-[40px] px-4 rounded-xl bg-[#075E54] text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                {tr('এখনই কার্টে নিন', 'Load to Cart')}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleActive(b)}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 text-[#111B21] text-xs font-bold flex items-center gap-1"
              >
                {b.isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {b.isActive ? tr('বিরতি', 'Pause') : tr('চালু', 'Resume')}
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(b.id)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-red-50 text-red-600 flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
