import React, { useEffect, useState } from 'react';
import { ArrowLeft, AlertTriangle, CalendarSync, Phone, MessageCircle, RefreshCw } from 'lucide-react';
import type { AutoBasket } from '../../types';
import { mapAutoBasketRow, supabase } from '../../lib/supabase';
import { buildWhatsAppLink } from '../../utils/bengali';
import { useLanguage } from '../../context/LanguageContext';

interface AdminAutoBasketsViewProps {
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onBack: () => void;
}

export const AdminAutoBasketsView: React.FC<AdminAutoBasketsViewProps> = ({
  onToast,
  onBack,
}) => {
  const { tr, num, qty } = useLanguage();
  const [baskets, setBaskets] = useState<AutoBasket[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  const loadBaskets = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('auto_baskets')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) {
        if (error.message.includes('auto_baskets') || error.code === '42P01') {
          setSchemaMissing(true);
          setBaskets([]);
          return;
        }
        throw error;
      }
      setSchemaMissing(false);
      setBaskets((data || []).map((r) => mapAutoBasketRow(r as Record<string, unknown>)));
    } catch (err) {
      onToast((err as Error)?.message || tr('তালিকা লোড করা যায়নি।', 'Could not load auto-baskets.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBaskets();
  }, []);

  const freqLabel = (f: AutoBasket['frequency']) =>
    f === 'daily'
      ? tr('দৈনিক', 'Daily')
      : f === 'monthly'
      ? tr('মাসিক', 'Monthly')
      : tr('সাপ্তাহিক', 'Weekly');

  return (
    <div className="space-y-5 pb-24 animate-fade-in">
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
              {tr('অটো বাজার সাবস্ক্রিপশন', 'Auto-Basket Subscriptions')}
            </h2>
            <p className="text-xs text-[#54656F]">
              {tr(`মোট ${num(baskets.length)}টি তালিকা`, `${num(baskets.length)} baskets`)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadBaskets()}
          className="min-w-[40px] min-h-[40px] rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#075E54]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {schemaMissing && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 leading-relaxed">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            {tr(
              'কাস্টমারদের অটো-বাজার তালিকা দেখতে Supabase SQL Editor-এ supabase_new_features_migration.sql ফাইলটি একবার Run করুন।',
              'Run supabase_new_features_migration.sql once in Supabase SQL Editor to view customer auto-baskets.'
            )}
          </span>
        </div>
      )}

      {!loading && !schemaMissing && baskets.length === 0 && (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center space-y-2">
          <CalendarSync className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-[#111B21]">
            {tr('এখনও কোনো কাস্টমার অটো বাজার সেট করেননি।', 'No customer auto-baskets yet.')}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {baskets.map((b) => (
          <div key={b.id} className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-[#111B21] text-base">{b.title}</p>
                <p className="text-xs text-[#54656F]">
                  {b.customerName} · {b.customerPhone}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  b.isActive ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {freqLabel(b.frequency)} · {b.isActive ? tr('চালু', 'Active') : tr('বিরতি', 'Paused')}
              </span>
            </div>

            <p className="text-xs text-[#54656F] bg-[#F6F8F7] rounded-xl px-3 py-2">
              {b.dayLabel ? `${b.dayLabel} · ` : ''}
              {b.preferredTime ? `${b.preferredTime} · ` : ''}
              {b.addressText}
            </p>

            <div className="flex flex-wrap gap-1.5">
              {b.items.map((it, idx) => (
                <span
                  key={`${it.productId}_${idx}`}
                  className="px-2.5 py-1 rounded-xl bg-[#E8F5E9] text-[#075E54] text-xs font-semibold tabular-nums"
                >
                  {it.name} ({qty(it.qty, it.unit)})
                </span>
              ))}
            </div>

            {b.customerPhone && (
              <div className="flex items-center gap-2 pt-1">
                <a
                  href={`tel:${b.customerPhone}`}
                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-[#111B21] text-xs font-bold flex items-center gap-1"
                >
                  <Phone className="w-3.5 h-3.5 text-[#075E54]" />
                  {tr('কল', 'Call')}
                </a>
                <a
                  href={buildWhatsAppLink(
                    b.customerPhone,
                    `আসসালামু আলাইকুম ${b.customerName}, আপনার "${b.title}" (${freqLabel(b.frequency)}) অটো-বাজার সম্পর্কে কথা বলছি।`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 rounded-xl bg-[#E8F5E9] text-[#075E54] text-xs font-bold flex items-center gap-1"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  {tr('হোয়াটসঅ্যাপ', 'WhatsApp')}
                </a>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
