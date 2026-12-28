import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  FileImage,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Volume2,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  isQuickListItem,
  isQuickListOrder,
  type Order,
  type QuickOrderRequest,
  type QuickOrderStatus,
} from '../../types';
import { mapQuickOrderRow, supabase } from '../../lib/supabase';
import { buildGoogleMapsNavLink, buildWhatsAppLink } from '../../utils/bengali';
import { useLanguage } from '../../context/LanguageContext';
import { VoiceNotePlayer } from '../VoiceNotePlayer';

interface AdminQuickOrdersViewProps {
  orders?: Order[];
  onOpenOrders?: (orderId?: string) => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onBack: () => void;
}

const STATUS_META: Record<QuickOrderStatus, { bn: string; en: string; cls: string }> = {
  pending: { bn: 'নতুন', en: 'New', cls: 'bg-amber-100 text-amber-900' },
  reviewed: { bn: 'দেখা হয়েছে', en: 'Reviewed', cls: 'bg-sky-100 text-sky-900' },
  confirmed: { bn: 'কনফার্মড', en: 'Confirmed', cls: 'bg-emerald-100 text-emerald-900' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', cls: 'bg-red-100 text-red-900' },
};

export const AdminQuickOrdersView: React.FC<AdminQuickOrdersViewProps> = ({
  orders = [],
  onOpenOrders,
  onToast,
  onBack,
}) => {
  const { tr, num, time } = useLanguage();
  const [items, setItems] = useState<QuickOrderRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data, error } = await supabase
        .from('quick_orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) {
        if (error.message.includes('quick_orders') || error.code === '42P01') {
          setSchemaMissing(true);
          setItems([]);
          return;
        }
        throw error;
      }
      setSchemaMissing(false);
      const mapped = (data || []).map((r) => mapQuickOrderRow(r as Record<string, unknown>));
      setItems(mapped);
      setReplyDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        mapped.forEach((m) => {
          if (next[m.id] === undefined) next[m.id] = m.adminNote || '';
        });
        return next;
      });
    } catch (err) {
      if (!silent) {
        onToast((err as Error)?.message || tr('তালিকা লোড করা যায়নি।', 'Could not load quick orders.'), 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const channel = supabase
      .channel('admin_quick_orders_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quick_orders' }, () => {
        void loadData(true);
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateItem = async (id: string, status: QuickOrderStatus) => {
    const adminNote = (replyDrafts[id] ?? '').trim();
    try {
      const { error } = await supabase
        .from('quick_orders')
        .update({ status, admin_note: adminNote, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status, adminNote } : it)));
      onToast(tr('কুইক অর্ডার আপডেট হয়েছে।', 'Quick order updated.'), 'success');
    } catch (err) {
      onToast((err as Error)?.message || tr('আপডেট করা যায়নি।', 'Could not update.'), 'error');
    }
  };

  // Build unified quick list combining dedicated quick_orders rows AND live orders containing quick list items
  const liveOrderQuickItems = orders
    .filter((o) => isQuickListOrder(o))
    .map((o) => {
      const qItem = o.items.find((it) => isQuickListItem(it));
      const mappedStatus: QuickOrderStatus =
        o.status === 'cancelled' || o.status === 'rejected'
          ? 'cancelled'
          : o.status === 'accepted' || o.status === 'on_the_way' || o.status === 'delivered'
          ? 'confirmed'
          : 'pending';
      return {
        orderId: o.id,
        orderNumber: o.orderNumber,
        id: qItem?.quickOrderId || `ord_q_${o.id}`,
        userId: o.userId,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        addressText: o.addressText,
        listText: qItem?.quickListText || o.note || '',
        imageDataUrl: qItem?.quickListImageUrl || '',
        voiceDataUrl: qItem?.quickListVoiceUrl || '',
        lat: o.lat,
        lng: o.lng,
        preferredTime: qItem?.quickListPreferredTime || o.deliverySlot || '',
        status: mappedStatus,
        adminNote: o.riderName ? `রাইডার: ${o.riderName}` : '',
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        isFromRealOrder: true,
      };
    });

  const existingIds = new Set(liveOrderQuickItems.map((x) => x.id));
  const mergedItems: Array<QuickOrderRequest & { orderId?: string; orderNumber?: string; isFromRealOrder?: boolean }> = [
    ...liveOrderQuickItems,
    ...items.filter((it) => !existingIds.has(it.id)),
  ].sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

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
              {tr('কুইক লিস্ট অর্ডারসমূহ', 'Quick List Orders')}
            </h2>
            <p className="text-xs text-[#54656F]">
              {tr(`মোট ${num(mergedItems.length)}টি বাজারের লিস্ট`, `${num(mergedItems.length)} requests`)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="min-w-[40px] min-h-[40px] rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#075E54]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {schemaMissing && mergedItems.length === 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 leading-relaxed">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            {tr(
              'নতুন কুইক লিস্ট অর্ডারগুলো সরাসরি মূল “অর্ডারসমূহ” ও এখানেই দেখতে পাবেন। পুরনো লিস্ট দেখতে Supabase SQL Editor-এ supabase_new_features_migration.sql ফাইলটি একবার Run করুন।',
              'New Quick List orders appear automatically right here and in Orders. Run supabase_new_features_migration.sql for legacy list sync.'
            )}
          </span>
        </div>
      )}

      {!loading && mergedItems.length === 0 && (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center space-y-2">
          <FileImage className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-[#111B21]">
            {tr('এখনও কোনো কুইক লিস্ট অর্ডার আসেনি।', 'No quick list orders yet.')}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {mergedItems.map((it) => {
          const meta = STATUS_META[it.status];
          const hasGps =
            typeof it.lat === 'number' &&
            typeof it.lng === 'number' &&
            Number.isFinite(it.lat) &&
            Number.isFinite(it.lng) &&
            (it.lat !== 0 || it.lng !== 0);

          return (
            <div key={it.id} className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-[#111B21] text-base">{it.customerName}</p>
                  <p className="text-xs text-[#54656F] tabular-nums">
                    {it.customerPhone} · {time(it.createdAt)}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${meta.cls}`}>
                  {tr(meta.bn, meta.en)}
                </span>
              </div>

              {(it.addressText || hasGps || it.preferredTime) && (
                <div className="text-xs text-[#54656F] bg-[#F6F8F7] rounded-xl px-3 py-2 space-y-1.5">
                  <p>
                    {it.addressText ? (
                      <>
                        {tr('ঠিকানা:', 'Address:')} {it.addressText}
                      </>
                    ) : (
                      hasGps && tr('GPS লোকেশন যুক্ত আছে', 'GPS location attached')
                    )}
                    {it.preferredTime ? ` · ${tr('সময়:', 'Time:')} ${it.preferredTime}` : ''}
                  </p>
                  {hasGps && (
                    <a
                      href={buildGoogleMapsNavLink(it.lat as number, it.lng as number)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-[#075E54] text-[11px] font-bold hover:bg-emerald-200"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {tr('গুগল ম্যাপে লোকেশন দেখুন', 'Open GPS in Google Maps')}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}

              {it.listText && (
                <div className="text-sm text-[#111B21] whitespace-pre-wrap bg-[#FAFBFB] border border-slate-200 rounded-2xl p-3">
                  {it.listText}
                </div>
              )}

              {/* Customer Voice Note Player — directly below the quick list order */}
              {it.voiceDataUrl && (
                <div className="rounded-2xl border border-[#075E54]/25 bg-[#F4FBF6] p-3 space-y-2">
                  <span className="text-xs font-bold text-[#075E54] flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 shrink-0" />
                    {tr('কাস্টমারের ভয়েস মেসেজ (প্লে করে শুনুন)', 'Customer Voice Note')}
                  </span>
                  <VoiceNotePlayer src={it.voiceDataUrl} downloadName={`voice_${it.id}`} />
                </div>
              )}

              {it.imageDataUrl && (
                <button
                  type="button"
                  onClick={() => setPreviewImg(it.imageDataUrl)}
                  className="block w-full overflow-hidden rounded-2xl border border-slate-200 hover:opacity-95"
                >
                  <img
                    src={it.imageDataUrl}
                    alt={tr('বাজারের লিস্ট', 'Shopping list')}
                    className="w-full max-h-60 object-cover"
                  />
                </button>
              )}

              <input
                type="text"
                value={replyDrafts[it.id] ?? ''}
                onChange={(e) =>
                  setReplyDrafts((prev) => ({ ...prev, [it.id]: e.target.value }))
                }
                placeholder={tr('অ্যাডমিন নোট / আনুমানিক বিল লিখুন...', 'Admin note / estimated bill...')}
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-slate-300 text-xs"
              />

              <div className="flex flex-wrap items-center gap-2">
                {it.customerPhone && (
                  <>
                    <a
                      href={`tel:${it.customerPhone}`}
                      className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-[#111B21] text-xs font-bold flex items-center gap-1"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#075E54]" />
                      {tr('কল', 'Call')}
                    </a>
                    <a
                      href={buildWhatsAppLink(
                        it.customerPhone,
                        `আসসালামু আলাইকুম ${it.customerName}, আপনার পাঠানো বাজারের লিস্টটি পেয়েছি।`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 rounded-xl bg-[#E8F5E9] text-[#075E54] text-xs font-bold flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {tr('হোয়াটসঅ্যাপ', 'WhatsApp')}
                    </a>
                  </>
                )}
                {it.isFromRealOrder && onOpenOrders ? (
                  <button
                    type="button"
                    onClick={() => onOpenOrders(it.orderId)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#075E54] text-white text-xs font-bold"
                  >
                    {tr(
                      `অর্ডার পরিচালনা করুন (${it.orderNumber || ''})`,
                      `Manage Order (${it.orderNumber || ''})`
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void updateItem(it.id, 'reviewed')}
                      className="min-h-[36px] px-3 rounded-xl bg-sky-600 text-white text-xs font-bold"
                    >
                      {tr('দেখা হয়েছে', 'Mark Reviewed')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateItem(it.id, 'confirmed')}
                      className="min-h-[36px] px-3 rounded-xl bg-[#075E54] text-white text-xs font-bold"
                    >
                      {tr('কনফার্ম', 'Confirm')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateItem(it.id, 'cancelled')}
                      className="min-h-[36px] px-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold"
                    >
                      {tr('বাতিল', 'Cancel')}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {previewImg && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImg(null)}
            className="fixed top-4 right-4 w-11 h-11 rounded-full bg-white text-[#111B21] flex items-center justify-center shadow-lg"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImg}
            alt="preview"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
