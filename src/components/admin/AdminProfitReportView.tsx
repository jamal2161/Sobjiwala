import React, { useMemo, useState } from 'react';
import { ArrowLeft, AlertTriangle, TrendingUp, DollarSign, Truck, Package } from 'lucide-react';
import type { Order, Product, ShopSettings } from '../../types';
import { MARKET_MAP } from '../../types';
import { buildProfitReport, type ProfitRange } from '../../utils/commerce';
import { useLanguage } from '../../context/LanguageContext';

interface AdminProfitReportViewProps {
  orders: Order[];
  products: Product[];
  settings: ShopSettings;
  onGoToProducts: () => void;
  onBack: () => void;
}

export const AdminProfitReportView: React.FC<AdminProfitReportViewProps> = ({
  orders,
  products,
  settings,
  onGoToProducts,
  onBack,
}) => {
  const { tr, taka, num, qty, productName } = useLanguage();
  const [range, setRange] = useState<ProfitRange>('today');

  const report = useMemo(
    () => buildProfitReport(orders, products, settings.productCosts, range),
    [orders, products, settings.productCosts, range]
  );

  const rangeTabs: Array<{ key: ProfitRange; bn: string; en: string }> = [
    { key: 'today', bn: 'আজ', en: 'Today' },
    { key: '7d', bn: '৭ দিন', en: '7 Days' },
    { key: '30d', bn: '৩০ দিন', en: '30 Days' },
    { key: 'all', bn: 'সব সময়', en: 'All Time' },
  ];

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
            {tr('ক্রয়মূল্য ও নিট লাভের রিপোর্ট', 'Cost Price & Profit Report')}
          </h2>
          <p className="text-xs text-[#54656F]">
            {tr(
              'শুধুমাত্র ডেলিভারি হওয়া অর্ডার থেকে হিসাব করা হয়েছে।',
              'Calculated strictly from delivered orders.'
            )}
          </p>
        </div>
      </div>

      {/* Range filter */}
      <div className="grid grid-cols-4 gap-2 bg-white p-1.5 rounded-2xl border border-slate-200">
        {rangeTabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setRange(t.key)}
            className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
              range === t.key ? 'bg-[#075E54] text-white' : 'text-[#54656F] hover:bg-slate-100'
            }`}
          >
            {tr(t.bn, t.en)}
          </button>
        ))}
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#54656F]">
            <DollarSign className="w-4 h-4 text-[#075E54]" />
            {tr('মোট বিক্রি', 'Total Sales')}
          </div>
          <p className="text-2xl font-extrabold text-[#111B21] tabular-nums">
            {taka(report.totalSalesRevenue)}
          </p>
          <p className="text-[11px] text-[#54656F] tabular-nums">
            {tr(`${num(report.ordersCount)}টি অর্ডার`, `${num(report.ordersCount)} orders`)}
          </p>
        </div>

        <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#54656F]">
            <Package className="w-4 h-4 text-amber-700" />
            {tr('মোট ক্রয়মূল্য', 'Total Cost')}
          </div>
          <p className="text-2xl font-extrabold text-amber-800 tabular-nums">
            {taka(report.totalProductCost)}
          </p>
          <p className="text-[11px] text-[#54656F] tabular-nums">
            {tr('পণ্য কেনার খরচ', 'Product purchase cost')}
          </p>
        </div>

        <div className="bg-gradient-to-br from-[#075E54] to-[#128C7E] text-white rounded-3xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white/85">
            <TrendingUp className="w-4 h-4" />
            {tr('পণ্য থেকে লাভ', 'Gross Profit')}
          </div>
          <p className="text-2xl font-extrabold tabular-nums">{taka(report.grossProfit)}</p>
          <p className="text-[11px] text-white/90 font-semibold tabular-nums">
            {tr(`লাভের হার: ${num(report.marginPercent)}%`, `Margin: ${num(report.marginPercent)}%`)}
          </p>
        </div>

        <div className="bg-[#E8F5E9] rounded-3xl border border-[#075E54]/20 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#075E54]">
            <Truck className="w-4 h-4" />
            {tr('ডেলিভারিসহ নিট লাভ', 'Net Profit (+Delivery)')}
          </div>
          <p className="text-2xl font-extrabold text-[#075E54] tabular-nums">
            {taka(report.netProfitWithDelivery)}
          </p>
          <p className="text-[11px] text-[#075E54]/80 tabular-nums">
            {tr(
              `ডেলিভারি +${taka(report.totalDeliveryIncome)} · পয়েন্ট −${taka(report.totalPointsDiscount)}`,
              `Delivery +${taka(report.totalDeliveryIncome)} · Pts −${taka(report.totalPointsDiscount)}`
            )}
          </p>
        </div>
      </div>

      {report.missingCostItemsCount > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-amber-900 text-xs leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              {tr(
                `${num(report.missingCostItemsCount)}টি বিক্রিত পণ্যে এখনও ক্রয়মূল্য বসানো হয়নি। সঠিক লাভ দেখতে পণ্য পেজে ক্রয়মূল্য বসান।`,
                `${num(report.missingCostItemsCount)} sold items have no cost price set. Add cost prices in Products for accurate profit.`
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToProducts}
            className="min-h-[34px] px-3 rounded-xl bg-amber-600 text-white text-[11px] font-bold shrink-0"
          >
            {tr('বসান', 'Add')}
          </button>
        </div>
      )}

      {/* Product breakdown */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-[#111B21]">
            {tr('পণ্যভিত্তিক লাভের হিসাব', 'Profit by Product')}
          </h3>
        </div>
        {report.productRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#54656F]">
            {tr('এই সময়ে কোনো ডেলিভারি হওয়া অর্ডার নেই।', 'No delivered orders in this period.')}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {report.productRows.map((row) => {
              const mMeta = MARKET_MAP[row.market];
              return (
                <div key={row.productId} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[#111B21] truncate">
                      {productName(row.productId, row.name)}
                    </p>
                    <p className="text-[11px] text-[#54656F] tabular-nums">
                      {mMeta.shortLabel} · {tr('বিক্রি:', 'Sold:')} {qty(row.qtySold, row.unit)} ·{' '}
                      {tr('আয়', 'Rev')} {taka(row.revenue)}
                      {row.hasCostPrice ? ` · ${tr('কেনা', 'Cost')} ${taka(row.totalCost)}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    {row.hasCostPrice ? (
                      <>
                        <p
                          className={`text-sm font-extrabold ${
                            row.profit >= 0 ? 'text-[#075E54]' : 'text-red-700'
                          }`}
                        >
                          {row.profit >= 0 ? '+' : ''}
                          {taka(row.profit)}
                        </p>
                        <p className="text-[10px] font-bold text-[#54656F]">
                          {num(row.marginPercent)}%
                        </p>
                      </>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                        {tr('ক্রয়মূল্য নেই', 'No cost')}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
