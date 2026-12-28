import React, { useMemo, useState } from 'react';
import { ArrowLeft, CheckSquare, Copy, Printer, ShoppingBag, Square } from 'lucide-react';
import { MARKET_MAP, MARKETS, type MarketKey, type Order, type Product, type ShopSettings } from '../../types';
import { buildWholesalePurchaseList } from '../../utils/commerce';
import { useLanguage } from '../../context/LanguageContext';

interface AdminPurchaseListViewProps {
  orders: Order[];
  products: Product[];
  settings: ShopSettings;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onBack: () => void;
}

const CHECK_KEY_PREFIX = 'sobjiwala_purchase_checked_';

export const AdminPurchaseListView: React.FC<AdminPurchaseListViewProps> = ({
  orders,
  products,
  settings,
  onToast,
  onBack,
}) => {
  const { tr, taka, num, qty, productName, unitLabel } = useLanguage();
  const todayKey = new Date().toISOString().slice(0, 10);
  const [includeOnTheWay, setIncludeOnTheWay] = useState(false);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(CHECK_KEY_PREFIX + todayKey);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const data = useMemo(
    () => buildWholesalePurchaseList(orders, products, settings.productCosts, includeOnTheWay),
    [orders, products, settings.productCosts, includeOnTheWay]
  );

  const grouped = useMemo(() => {
    const map = new Map<MarketKey, typeof data.rows>();
    MARKETS.forEach((m) => map.set(m.key, []));
    data.rows.forEach((r) => {
      const list = map.get(r.market) || [];
      list.push(r);
      map.set(r.market, list);
    });
    return MARKETS.map((m) => ({ meta: m, rows: map.get(m.key) || [] })).filter((g) => g.rows.length > 0);
  }, [data.rows]);

  const toggleCheck = (key: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(CHECK_KEY_PREFIX + todayKey, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const handleCopyText = async () => {
    if (data.rows.length === 0) return;
    const lines: string[] = [
      `পাইকারি বাজারের লিস্ট — ${todayKey}`,
      `মোট অর্ডার: ${data.totalOrders}টি`,
      '',
    ];
    for (const g of grouped) {
      lines.push(`【${g.meta.label}】`);
      for (const r of g.rows) {
        const mark = checkedMap[`${r.productId}__${r.unit}`] ? '✓' : '•';
        const costPart = r.estimatedCost > 0 ? ` (~৳${r.estimatedCost})` : '';
        lines.push(`${mark} ${r.name}: ${r.totalQty} ${unitLabel(r.unit)}${costPart}`);
      }
      lines.push('');
    }
    if (data.totalEstimatedCost > 0) {
      lines.push(`আনুমানিক মোট বাজার খরচ: ৳${data.totalEstimatedCost}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast(tr('লিস্টটি কপি হয়েছে! এখন সাপ্লায়ারকে পাঠান।', 'Purchase list copied!'), 'success');
    } catch {
      onToast(tr('কপি করা যায়নি।', 'Could not copy.'), 'error');
    }
  };

  return (
    <div className="space-y-5 pb-24 animate-fade-in">
      <div className="flex items-center gap-3 print:hidden">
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
            {tr('সাপ্লায়ার ও পাইকারি বাজারের লিস্ট', 'Wholesale Purchase List')}
          </h2>
          <p className="text-xs text-[#54656F]">
            {tr(
              'অপেক্ষমাণ ও গৃহীত সব অর্ডার মিলিয়ে অটোমেটিক হিসাব।',
              'Auto-aggregated from all pending & accepted orders.'
            )}
          </p>
        </div>
      </div>

      {/* Summary header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[#54656F]">{tr('মোট সক্রিয় অর্ডার', 'Active Orders')}</p>
            <p className="text-xl font-extrabold text-[#111B21] tabular-nums">
              {num(data.totalOrders)} {tr('টি অর্ডার', 'orders')} · {num(data.rows.length)} {tr('আইটেম', 'items')}
            </p>
          </div>
          {data.totalEstimatedCost > 0 && (
            <div className="text-right">
              <p className="text-xs text-[#54656F]">{tr('আনুমানিক খরচ', 'Est. Cost')}</p>
              <p className="text-xl font-extrabold text-[#075E54] tabular-nums">
                {taka(data.totalEstimatedCost)}
              </p>
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#111B21] cursor-pointer print:hidden">
          <input
            type="checkbox"
            checked={includeOnTheWay}
            onChange={(e) => setIncludeOnTheWay(e.target.checked)}
            className="w-4 h-4 accent-[#075E54]"
          />
          {tr('ডেলিভারির পথে থাকা অর্ডারও যোগ করুন', 'Also include on-the-way orders')}
        </label>

        <div className="grid grid-cols-2 gap-2.5 print:hidden">
          <button
            type="button"
            disabled={data.rows.length === 0}
            onClick={() => void handleCopyText()}
            className="min-h-[42px] rounded-2xl bg-[#075E54] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Copy className="w-4 h-4" />
            {tr('হোয়াটসঅ্যাপে কপি', 'Copy List')}
          </button>
          <button
            type="button"
            disabled={data.rows.length === 0}
            onClick={() => window.print()}
            className="min-h-[42px] rounded-2xl bg-slate-100 text-[#111B21] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            {tr('প্রিন্ট করুন', 'Print')}
          </button>
        </div>
      </div>

      {grouped.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center space-y-2">
          <ShoppingBag className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-[#111B21]">
            {tr('বর্তমানে কোনো পেন্ডিং বা গৃহীত অর্ডার নেই।', 'No pending or accepted orders right now.')}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(({ meta, rows }) => (
            <div key={meta.key} className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
              <div className={`px-4 py-3 ${MARKET_MAP[meta.key].headerBg} flex items-center justify-between`}>
                <span className="font-bold text-sm">{meta.label}</span>
                <span className="text-xs font-bold opacity-90 tabular-nums">
                  {num(rows.length)} {tr('টি আইটেম', 'items')}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const key = `${r.productId}__${r.unit}`;
                  const checked = Boolean(checkedMap[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleCheck(key)}
                      className={`w-full px-4 py-3.5 flex items-start justify-between gap-3 text-left transition-colors ${
                        checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {checked ? (
                          <CheckSquare className="w-5 h-5 text-[#075E54] shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className={`text-sm font-bold ${checked ? 'line-through text-[#54656F]' : 'text-[#111B21]'}`}>
                            {productName(r.productId, r.name)}
                          </p>
                          <p className="text-[11px] text-[#54656F] tabular-nums">
                            {tr(`${num(r.orderCount)}টি অর্ডারে`, `in ${num(r.orderCount)} orders`)}
                            {r.estimatedCost > 0 ? ` · ${tr('আনুমানিক', 'Est.')} ${taka(r.estimatedCost)}` : ''}
                          </p>
                          {r.prepNotes.length > 0 && (
                            <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                              {tr('নোট:', 'Prep:')} {r.prepNotes.join(', ')}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="text-base font-extrabold text-[#075E54] tabular-nums shrink-0 whitespace-nowrap">
                        {qty(r.totalQty, r.unit)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
