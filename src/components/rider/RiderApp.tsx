import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquareText,
  PackageCheck,
  Phone,
  RefreshCw,
  Truck,
  Banknote,
  Wallet,
  Send,
  Clock,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { restoreScrollPosition, scrollToTopInstant } from '../../utils/scroll';
import {
  DEFAULT_SETTINGS,
  isQuickListItem,
  type Order,
  type RiderCashHandover,
  type ShopSettings,
} from '../../types';
import {
  buildWhatsAppLink,
  isSameDay,
} from '../../utils/bengali';
import {
  getAlarmPref,
  installSilentAlarmAutoUnlock,
  setAlarmPref,
  startAlarmSound,
  stopAlarmSound,
  subscribeAlarmPref,
} from '../../lib/alarmAudio';
import { useAlarmSettings } from '../../hooks/useAlarmSettings';
import { ActiveOrderAlarmOverlay } from '../ActiveOrderAlarmOverlay';
import {
  isPermissionDeniedError,
  isSchemaMissingError,
  mapCashHandoverRow,
  mapOrderRow,
  mergeAllSettingsRows,
  supabase,
} from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { LanguageToggle } from '../LanguageToggle';
import { LocationMap } from '../LocationMap';
import { Toast, type ToastMessage, type ToastTone } from '../Toast';
import { LogoutConfirmModal } from '../LogoutConfirmModal';
import { CallOptionsModal, type CallTarget } from '../CallOptionsModal';
import { OrderCallProvider } from '../../context/OrderCallContext';
import { useOrderChatUnread } from '../../hooks/useOrderChatUnread';
import { RiderProfileView } from './RiderProfileView';
import { VoiceNotePlayer } from '../VoiceNotePlayer';

type RiderFilter = 'accepted' | 'on_the_way' | 'delivered' | 'cancelled';
type RiderView = 'home' | 'profile';

const RIDER_SECTIONS: Array<{
  key: RiderFilter;
  titleBn: string;
  titleEn: string;
  emptyBn: string;
  emptyEn: string;
}> = [
  {
    key: 'accepted',
    titleBn: 'অ্যাসাইন করা অর্ডার',
    titleEn: 'Assigned Orders',
    emptyBn: 'নতুন কোনো অ্যাসাইন অর্ডার নেই',
    emptyEn: 'No newly assigned orders',
  },
  {
    key: 'on_the_way',
    titleBn: 'ডেলিভারির পথে',
    titleEn: 'On the Way',
    emptyBn: 'ডেলিভারির পথে কোনো অর্ডার নেই',
    emptyEn: 'No orders currently on the way',
  },
  {
    key: 'delivered',
    titleBn: 'সম্পন্ন অর্ডার',
    titleEn: 'Delivered Orders',
    emptyBn: 'এখনও কোনো ডেলিভারি সম্পন্ন হয়নি',
    emptyEn: 'No delivered orders yet',
  },
  {
    key: 'cancelled',
    titleBn: 'বাতিল / প্রত্যাখ্যাত',
    titleEn: 'Cancelled / Rejected',
    emptyBn: 'কোনো বাতিল বা প্রত্যাখ্যাত অর্ডার নেই',
    emptyEn: 'No cancelled or rejected orders',
  },
];

export const RiderApp: React.FC = () => {
  const { firebaseUser, profile, authReady, logout } = useAuth();
  const { tr, num, taka, qty, time, statusLabel, productName, slotLabel, shopNameText } = useLanguage();
  const uid = firebaseUser?.id;

  const [orders, setOrders] = useState<Order[]>([]);
  const [cashHandovers, setCashHandovers] = useState<RiderCashHandover[]>([]);
  const [cashSchemaMissing, setCashSchemaMissing] = useState(false);
  const [showHandoverModal, setShowHandoverModal] = useState(false);
  const [handoverAmountInput, setHandoverAmountInput] = useState('');
  const [handoverNote, setHandoverNote] = useState('');
  const [submittingHandover, setSubmittingHandover] = useState(false);
  const [settings, setSettings] = useState<ShopSettings>({ ...DEFAULT_SETTINGS });
  const [view, setView] = useState<RiderView>('home');
  const [filter, setFilter] = useState<RiderFilter>('accepted');
  const [expandedMapId, setExpandedMapId] = useState<string | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [detailMapOpen, setDetailMapOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeliverOrder, setConfirmDeliverOrder] = useState<Order | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [callTarget, setCallTarget] = useState<CallTarget | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const knownAssignedRef = useRef<Set<string> | null>(null);
  const { alarmSettings } = useAlarmSettings(Boolean(authReady && uid));
  const alarmSettingsRef = useRef(alarmSettings);
  alarmSettingsRef.current = alarmSettings;

  const activeChatOrderIds = useMemo(
    () =>
      orders
        .filter((o) => o.riderId && (o.status === 'accepted' || o.status === 'on_the_way'))
        .map((o) => o.id),
    [orders]
  );
  const unreadByOrder = useOrderChatUnread(activeChatOrderIds, uid);

  // Persistent Rider alarm ON/OFF preference (lives in Profile, stays ON/OFF across reloads)
  const [riderAlarmOn, setRiderAlarmOn] = useState<boolean>(() => getAlarmPref('rider'));
  const riderAlarmOnRef = useRef(riderAlarmOn);
  riderAlarmOnRef.current = riderAlarmOn;
  const riderTempMuted = !riderAlarmOn;

  useEffect(() => subscribeAlarmPref('rider', setRiderAlarmOn), []);

  useEffect(() => {
    if (!riderAlarmOn) return;
    return installSilentAlarmAutoUnlock(riderAlarmOnRef);
  }, [riderAlarmOn]);

  const [riderAlarmQueue, setRiderAlarmQueue] = useState<Order[]>([]);

  const enqueueRiderAssignmentAlarm = (incomingOrders: Order[]) => {
    if (incomingOrders.length === 0) return;
    setRiderAlarmQueue((prev) => {
      const existing = new Set(prev.map((o) => o.id));
      const added = incomingOrders.filter((o) => !existing.has(o.id));
      return added.length > 0 ? [...added, ...prev] : prev;
    });
    const cfg = alarmSettingsRef.current;
    if (cfg.riderAlarmEnabled && riderAlarmOnRef.current) {
      void startAlarmSound({
        toneId: cfg.riderAlarmToneId,
        volume: cfg.riderAlarmVolume,
        loop: cfg.riderAlarmLoop,
      });
    }
  };

  const handleMuteRiderAlarm = () => {
    stopAlarmSound();
    setRiderAlarmQueue([]);
  };

  const handleAcceptAlarmDelivery = (order: Order) => {
    stopAlarmSound();
    setRiderAlarmQueue((prev) => prev.filter((o) => o.id !== order.id));
    setView('home');
    switchFilter('accepted');
    setDetailMapOpen(false);
    setDetailOrderId(order.id);
    showToast(
      tr(
        `অর্ডার ${order.orderNumber} গ্রহণ করা হয়েছে — ডেলিভারির তথ্য দেখুন।`,
        `Delivery ${order.orderNumber} accepted — review details below.`
      ),
      'success'
    );
  };

  useEffect(() => {
    if (!alarmSettings.riderAlarmEnabled || riderTempMuted) {
      stopAlarmSound();
    }
  }, [alarmSettings.riderAlarmEnabled, riderTempMuted]);

  useEffect(() => {
    return () => {
      stopAlarmSound();
    };
  }, []);

  const detailOrder = useMemo(
    () => (detailOrderId ? orders.find((o) => o.id === detailOrderId) ?? null : null),
    [detailOrderId, orders]
  );

  useBodyScrollLock(Boolean(detailOrder));

  const scrollMapRef = useRef<Record<string, number>>({});
  const suppressSaveUntilRef = useRef(0);
  const viewRef = useRef<RiderView>(view);
  const filterRef = useRef<RiderFilter>(filter);
  const isFirstMountRef = useRef(true);
  const horizontalTrackRef = useRef<HTMLDivElement | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  viewRef.current = view;
  filterRef.current = filter;

  const riderOverlayKey = callTarget
    ? 'call'
    : confirmDeliverOrder
      ? 'deliver'
      : showHandoverModal
        ? 'handover'
        : showLogoutConfirm
          ? 'logout'
          : detailOrderId
            ? 'detail'
            : view === 'profile'
              ? 'profile'
              : '';
  const riderOverlayStateRef = useRef({
    callTarget,
    confirmDeliverOrder,
    showHandoverModal,
    showLogoutConfirm,
    detailOrderId,
    view,
  });
  riderOverlayStateRef.current = {
    callTarget,
    confirmDeliverOrder,
    showHandoverModal,
    showLogoutConfirm,
    detailOrderId,
    view,
  };
  const riderHistoryDepthRef = useRef(0);
  const riderPoppingRef = useRef(false);
  const lastRiderOverlayRef = useRef('');

  useEffect(() => {
    const onPop = () => {
      if (riderHistoryDepthRef.current > 0) riderHistoryDepthRef.current -= 1;
      const s = riderOverlayStateRef.current;
      if (
        !s.callTarget &&
        !s.confirmDeliverOrder &&
        !s.showHandoverModal &&
        !s.showLogoutConfirm &&
        !s.detailOrderId &&
        s.view !== 'profile'
      ) {
        return;
      }
      riderPoppingRef.current = true;
      if (s.callTarget) setCallTarget(null);
      else if (s.confirmDeliverOrder) setConfirmDeliverOrder(null);
      else if (s.showHandoverModal) setShowHandoverModal(false);
      else if (s.showLogoutConfirm) setShowLogoutConfirm(false);
      else if (s.detailOrderId) setDetailOrderId(null);
      else if (s.view === 'profile') setView('home');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const prev = lastRiderOverlayRef.current;
    lastRiderOverlayRef.current = riderOverlayKey;
    if (riderPoppingRef.current) {
      riderPoppingRef.current = false;
      return;
    }
    if (prev === riderOverlayKey || !riderOverlayKey) return;
    window.history.pushState({ sobjiwalaRider: riderOverlayKey }, '');
    riderHistoryDepthRef.current += 1;
  }, [riderOverlayKey]);

  useEffect(() => {
    const onScroll = () => {
      if (Date.now() < suppressSaveUntilRef.current) return;
      if (viewRef.current === 'home') {
        scrollMapRef.current.home = window.scrollY;
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const openProfileView = () => {
    if (view === 'profile') return;
    scrollMapRef.current.home = window.scrollY;
    suppressSaveUntilRef.current = Date.now() + 260;
    setView('profile');
  };

  const backToHomeView = () => {
    if (view === 'home') return;
    suppressSaveUntilRef.current = Date.now() + 260;
    if (
      riderHistoryDepthRef.current > 0 &&
      window.history.state &&
      typeof window.history.state === 'object' &&
      (window.history.state as { sobjiwalaRider?: string }).sobjiwalaRider === 'profile'
    ) {
      window.history.back();
      return;
    }
    setView('home');
  };

  const syncTrackPosition = (target: RiderFilter, behavior: ScrollBehavior = 'auto') => {
    const track = horizontalTrackRef.current;
    if (!track || track.clientWidth <= 0) return;
    const idx = RIDER_SECTIONS.findIndex((s) => s.key === target);
    if (idx < 0) return;
    const left = idx * track.clientWidth;
    if (behavior === 'smooth') {
      programmaticScrollUntilRef.current = Date.now() + 600;
      track.scrollTo({ left, behavior: 'smooth' });
    } else {
      programmaticScrollUntilRef.current = Date.now() + 120;
      track.scrollLeft = left;
    }
  };

  const switchFilter = (next: RiderFilter) => {
    setFilter(next);
    const track = horizontalTrackRef.current;
    if (track && track.clientWidth > 0) {
      const idx = RIDER_SECTIONS.findIndex((s) => s.key === next);
      if (idx >= 0) {
        programmaticScrollUntilRef.current = Date.now() + 600;
        track.scrollTo({ left: idx * track.clientWidth, behavior: 'smooth' });
      }
    }
  };

  const handleTrackScroll = () => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    const track = horizontalTrackRef.current;
    if (!track || track.clientWidth <= 0) return;
    const rawIdx = Math.round(track.scrollLeft / track.clientWidth);
    const idx = Math.max(0, Math.min(RIDER_SECTIONS.length - 1, rawIdx));
    const nextKey = RIDER_SECTIONS[idx]?.key;
    if (nextKey && nextKey !== filterRef.current) {
      setFilter(nextKey);
    }
  };

  useLayoutEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      scrollToTopInstant();
      const raf = window.requestAnimationFrame(scrollToTopInstant);
      return () => window.cancelAnimationFrame(raf);
    }
    suppressSaveUntilRef.current = Date.now() + 260;
    if (view === 'profile') {
      scrollToTopInstant();
      const raf = window.requestAnimationFrame(scrollToTopInstant);
      return () => window.cancelAnimationFrame(raf);
    }
    const savedY = scrollMapRef.current.home;
    const restoreCleanup =
      savedY !== undefined && savedY > 0 ? restoreScrollPosition(savedY) : undefined;
    const raf = window.requestAnimationFrame(() => {
      syncTrackPosition(filterRef.current, 'auto');
    });
    return () => {
      window.cancelAnimationFrame(raf);
      restoreCleanup?.();
    };
  }, [view]);

  useLayoutEffect(() => {
    if (view !== 'home' || loading) return;
    syncTrackPosition(filterRef.current, 'auto');
    const raf = window.requestAnimationFrame(() => {
      syncTrackPosition(filterRef.current, 'auto');
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loading, view]);

  useEffect(() => {
    const onResize = () => {
      if (viewRef.current === 'home') {
        syncTrackPosition(filterRef.current, 'auto');
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const showToast = (text: string, tone: ToastTone = 'success') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;

    const loadOrders = async (alertNew: boolean) => {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('rider_id', uid)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!active) return;
      if (error) {
        const msg = String(error.message || '');
        if (msg.toLowerCase().includes('rider_id') || error.code === '42703') {
          setLoadError(
            tr(
              'Supabase-এ রাইডার মাইগ্রেশন (supabase_rider_migration.sql) এখনও Run করা হয়নি।',
              'The rider migration (supabase_rider_migration.sql) has not been run in Supabase yet.'
            )
          );
        } else {
          setLoadError(msg || tr('অর্ডার লোড করা যায়নি।', 'Could not load orders.'));
        }
        setLoading(false);
        return;
      }

      setLoadError('');
      const list = (data || []).map((row) => mapOrderRow(row as Record<string, unknown>));
      const activeIds = new Set(
        list.filter((o) => o.status === 'accepted').map((o) => o.id)
      );

      if (alertNew && knownAssignedRef.current !== null) {
        const brandNew = list.filter(
          (o) => o.status === 'accepted' && !knownAssignedRef.current!.has(o.id)
        );
        if (brandNew.length > 0) {
          enqueueRiderAssignmentAlarm(brandNew);
          const msg = tr(
            `নতুন ডেলিভারি অ্যাসাইন হয়েছে! (${brandNew[0].orderNumber})`,
            `New delivery assigned! (${brandNew[0].orderNumber})`
          );
          showToast(msg, 'info');
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(tr('সবজিওয়ালা রাইডার — নতুন ডেলিভারি!', 'Sobjiwala Rider — New Delivery!'), {
              body: msg,
            });
          }
        }
      }

      knownAssignedRef.current = activeIds;
      setOrders(list);
      setLoading(false);
    };

    const loadSettings = async () => {
      const { data, error } = await supabase
        .from('settings')
        .select('*')
        .in('id', ['shop', 'policies']);
      if (!active || error || !data) return;
      setSettings((prev) =>
        mergeAllSettingsRows(prev, data as Array<Record<string, unknown>>)
      );
    };

    const loadCashHandovers = async () => {
      const { data, error } = await supabase
        .from('rider_cash_handovers')
        .select('*')
        .eq('rider_id', uid)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!active) return;
      if (error) {
        if (isSchemaMissingError(error) || isPermissionDeniedError(error)) {
          setCashSchemaMissing(true);
        }
        return;
      }
      setCashSchemaMissing(false);
      if (data) {
        setCashHandovers(data.map((row) => mapCashHandoverRow(row as Record<string, unknown>)));
      }
    };

    loadOrders(false);
    loadSettings();
    loadCashHandovers();

    const channel = supabase
      .channel(`rider-${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `rider_id=eq.${uid}` },
        (payload) => {
          const raw = payload.new as Record<string, unknown> | undefined;
          if (raw && raw.id && (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE')) {
            const incoming = mapOrderRow(raw);
            if (
              incoming.status === 'accepted' &&
              knownAssignedRef.current !== null &&
              !knownAssignedRef.current.has(incoming.id)
            ) {
              const nextSet = new Set(knownAssignedRef.current);
              nextSet.add(incoming.id);
              knownAssignedRef.current = nextSet;
              setOrders((prev) => [incoming, ...prev.filter((o) => o.id !== incoming.id)]);
              enqueueRiderAssignmentAlarm([incoming]);
              const msg = tr(
                `নতুন ডেলিভারি অ্যাসাইন হয়েছে! (${incoming.orderNumber})`,
                `New delivery assigned! (${incoming.orderNumber})`
              );
              showToast(msg, 'info');
              if ('Notification' in window && Notification.permission === 'granted') {
                new Notification(tr('সবজিওয়ালা রাইডার — নতুন ডেলিভারি!', 'Sobjiwala Rider — New Delivery!'), {
                  body: msg,
                });
              }
              return;
            }
          }
          loadOrders(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rider_cash_handovers', filter: `rider_id=eq.${uid}` },
        () => {
          loadCashHandovers();
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, () => {
        loadSettings();
      })
      .subscribe();

    const handleWakeSync = () => {
      if (document.visibilityState === 'visible') {
        loadOrders(true);
        loadSettings();
        loadCashHandovers();
      }
    };
    window.addEventListener('online', handleWakeSync);
    document.addEventListener('visibilitychange', handleWakeSync);

    return () => {
      active = false;
      window.removeEventListener('online', handleWakeSync);
      document.removeEventListener('visibilitychange', handleWakeSync);
      supabase.removeChannel(channel);
    };
  }, [authReady, uid, reloadTick]);

  const counts = useMemo(() => {
    const accepted = orders.filter((o) => o.status === 'accepted').length;
    const onTheWay = orders.filter((o) => o.status === 'on_the_way').length;
    const deliveredOrders = orders.filter((o) => o.status === 'delivered');
    const cancelledOrders = orders.filter(
      (o) => o.status === 'cancelled' || o.status === 'rejected'
    );
    const deliveredToday = deliveredOrders.filter((o) =>
      isSameDay(o.deliveredAt || o.updatedAt || o.createdAt)
    );
    const deliveredTodayAmount = deliveredToday.reduce((sum, o) => sum + o.total, 0);
    const cashToCollect = orders
      .filter((o) => (o.status === 'accepted' || o.status === 'on_the_way') && o.paymentMethod === 'cod')
      .reduce((sum, o) => sum + o.total, 0);
    const totalCodDelivered = deliveredOrders
      .filter((o) => o.paymentMethod === 'cod')
      .reduce((sum, o) => sum + o.total, 0);
    const acceptedHandoverAmount = cashHandovers
      .filter((h) => h.status === 'accepted')
      .reduce((sum, h) => sum + h.amount, 0);
    const pendingHandoverAmount = cashHandovers
      .filter((h) => h.status === 'pending')
      .reduce((sum, h) => sum + h.amount, 0);
    const cashInHand = Math.max(0, totalCodDelivered - acceptedHandoverAmount - pendingHandoverAmount);
    const pendingCount = cashHandovers.filter((h) => h.status === 'pending').length;

    return {
      accepted,
      onTheWay,
      deliveredCount: deliveredOrders.length,
      cancelledCount: cancelledOrders.length,
      deliveredTodayCount: deliveredToday.length,
      deliveredTodayAmount,
      cashToCollect,
      totalCodDelivered,
      cashInHand,
      acceptedHandoverAmount,
      pendingHandoverAmount,
      pendingCount,
    };
  }, [orders, cashHandovers]);

  const handleOpenHandoverModal = () => {
    setHandoverAmountInput(counts.cashInHand > 0 ? String(counts.cashInHand) : '');
    setHandoverNote('');
    setShowHandoverModal(true);
  };

  const handleSubmitCashHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    const amt = Math.round(Number(handoverAmountInput));
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast(tr('সঠিক টাকার পরিমাণ লিখুন।', 'Please enter a valid amount.'), 'error');
      return;
    }
    if (amt > counts.cashInHand) {
      showToast(
        counts.pendingHandoverAmount > 0
          ? tr(
              `আগের ${taka(counts.pendingHandoverAmount)} পেন্ডিং আছে! এখন নতুন হাতে থাকা সর্বোচ্চ ${taka(counts.cashInHand)} জমা দিতে পারবেন।`,
              `Previous ${taka(counts.pendingHandoverAmount)} is still pending! You can submit up to ${taka(counts.cashInHand)} of new cash.`
            )
          : tr(
              `আপনার হাতে হিসাব অনুযায়ী ${taka(counts.cashInHand)} আছে।`,
              `You only have ${taka(counts.cashInHand)} cash in hand.`
            ),
        'error'
      );
      return;
    }
    setSubmittingHandover(true);
    try {
      const { data: inserted, error } = await supabase
        .from('rider_cash_handovers')
        .insert({
          rider_id: uid,
          rider_name: profile?.name || tr('রাইডার', 'Rider'),
          rider_phone: profile?.phone || '',
          amount: amt,
          note: handoverNote.trim().slice(0, 300),
          status: 'pending',
          admin_note: '',
        })
        .select('*')
        .single();
      if (error) {
        if (isSchemaMissingError(error) || isPermissionDeniedError(error)) {
          setCashSchemaMissing(true);
        }
        throw error;
      }
      if (inserted) {
        const mapped = mapCashHandoverRow(inserted as Record<string, unknown>);
        setCashHandovers((prev) => [mapped, ...prev.filter((h) => h.id !== mapped.id)]);
      }
      setShowHandoverModal(false);
      setHandoverAmountInput('');
      setHandoverNote('');
      showToast(
        tr(
          `${taka(amt)} আলাদাভাবে পেন্ডিং হিসেবে অ্যাডমিনকে পাঠানো হয়েছে! নতুন ডেলিভারির ক্যাশ আলাদাভাবে যোগ হবে।`,
          `Sent ${taka(amt)} as a separate pending handover! New delivery cash will accumulate separately.`
        ),
        'success'
      );
    } catch (error) {
      showToast(
        (error as Error)?.message ||
          tr('ক্যাশ জমার অনুরোধ পাঠানো যায়নি।', 'Could not submit cash handover.'),
        'error'
      );
    } finally {
      setSubmittingHandover(false);
    }
  };

  const ordersBySection = useMemo(
    () => ({
      accepted: orders.filter((o) => o.status === 'accepted'),
      on_the_way: orders.filter((o) => o.status === 'on_the_way'),
      delivered: orders.filter((o) => o.status === 'delivered'),
      cancelled: orders.filter((o) => o.status === 'cancelled' || o.status === 'rejected'),
    }),
    [orders]
  );

  const handleDispatch = async (order: Order) => {
    setBusyId(order.id);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('orders')
        .update({
          status: 'on_the_way',
          dispatched_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', order.id);
      if (error) throw error;
      showToast(
        tr(`অর্ডার ${order.orderNumber}: ডেলিভারির পথে!`, `Order ${order.orderNumber}: On the way!`),
        'success'
      );
      switchFilter('on_the_way');
    } catch (error) {
      showToast((error as Error)?.message || tr('স্ট্যাটাস আপডেট করা যায়নি।', 'Could not update status.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelivered = async () => {
    if (!confirmDeliverOrder) return;
    const order = confirmDeliverOrder;
    setBusyId(order.id);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('orders')
        .update({
          status: 'delivered',
          delivered_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', order.id);
      if (error) throw error;
      showToast(
        tr(`অর্ডার ${order.orderNumber} সফলভাবে ডেলিভারি হয়েছে!`, `Order ${order.orderNumber} delivered!`),
        'success'
      );
      setConfirmDeliverOrder(null);
      switchFilter('delivered');
    } catch (error) {
      showToast((error as Error)?.message || tr('ডেলিভারি সম্পন্ন করা যায়নি।', 'Could not complete delivery.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCallShop = () =>
    setCallTarget({
      name: shopNameText(settings.shopName),
      roleLabel: tr('দোকান', 'Shop'),
      phone: settings.phone,
      whatsapp: settings.whatsapp,
      message: tr(
        `আসসালামু আলাইকুম, আমি রাইডার (${profile?.name || ''})। ডেলিভারি নিয়ে কথা বলতে চাই।`,
        `Assalamu Alaikum, I am rider (${profile?.name || ''}). Calling regarding a delivery.`
      ),
    });

  return (
    <OrderCallProvider role="rider" onToast={showToast}>
      <div className="min-h-screen bg-[#F6F8F7] flex flex-col">
      {/* Rider Header */}
      <header className="sticky top-0 z-30 bg-[#075E54] text-white px-3 sm:px-4 h-16 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/15 overflow-hidden flex items-center justify-center shrink-0 ring-1 ring-white/25">
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.name || tr('রাইডার', 'Rider')}
                className="w-full h-full object-cover"
              />
            ) : (
              <Truck className="w-5 h-5 text-[#DCF8C6]" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-base sm:text-lg font-bold leading-tight truncate">
              {shopNameText(settings.shopName)} {tr('রাইডার', 'Rider')}
            </p>
            <p className="text-xs text-white/80 truncate">{profile?.name || tr('ডেলিভারি ম্যান', 'Delivery Rider')}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <LanguageToggle variant="header" className="mr-0.5" />
          <button
            type="button"
            onClick={() => {
              const nextEnabled = !riderAlarmOn;
              setAlarmPref('rider', nextEnabled);
              setRiderAlarmOn(nextEnabled);
              if (!nextEnabled) stopAlarmSound();
              showToast(
                nextEnabled
                  ? tr('রাইডার অ্যালার্ম চালু করা হয়েছে।', 'Rider alarm turned ON.')
                  : tr('রাইডার অ্যালার্ম বন্ধ করা হয়েছে।', 'Rider alarm turned OFF.'),
                'info'
              );
            }}
            aria-label={
              riderTempMuted
                ? tr('অ্যালার্ম আনমিউট করুন', 'Unmute alarm')
                : tr('অ্যালার্ম সাময়িক মিউট করুন', 'Mute alarm temporarily')
            }
            title={
              riderTempMuted
                ? tr('অ্যালার্ম আনমিউট করুন', 'Unmute alarm')
                : tr('অ্যালার্ম সাময়িক মিউট করুন', 'Mute alarm temporarily')
            }
            className={`min-w-[38px] sm:min-w-[42px] min-h-[38px] sm:min-h-[42px] rounded-xl flex items-center justify-center transition-colors ${
              riderTempMuted ? 'bg-amber-500/90 text-white' : 'hover:bg-white/10'
            }`}
          >
            {riderTempMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={handleCallShop}
            aria-label={tr('দোকানে কল করুন', 'Call shop')}
            className="min-w-[38px] sm:min-w-[42px] min-h-[38px] sm:min-h-[42px] rounded-xl hover:bg-white/10 flex items-center justify-center"
            title={tr('দোকানে কল করুন', 'Call shop')}
          >
            <Phone className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadTick((v) => v + 1);
            }}
            aria-label={tr('রিফ্রেশ করুন', 'Refresh')}
            className="min-w-[38px] sm:min-w-[42px] min-h-[38px] sm:min-h-[42px] rounded-xl hover:bg-white/10 flex items-center justify-center"
          >
            <RefreshCw className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => (view === 'profile' ? backToHomeView() : openProfileView())}
            aria-label={tr('রাইডার প্রোফাইল', 'Rider Profile')}
            title={tr('রাইডার প্রোফাইল', 'Rider Profile')}
            className={`min-w-[38px] sm:min-w-[42px] min-h-[38px] sm:min-h-[42px] rounded-xl flex items-center justify-center transition-colors ${
              view === 'profile' ? 'bg-white/25 ring-2 ring-[#DCF8C6]' : 'hover:bg-white/10'
            }`}
          >
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.name || tr('প্রোফাইল', 'Profile')}
                className="w-7 h-7 rounded-lg object-cover ring-1 ring-white/40"
              />
            ) : (
              <User className="w-5 h-5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(true)}
            aria-label={tr('লগআউট', 'Log out')}
            className="min-w-[38px] sm:min-w-[42px] min-h-[38px] sm:min-h-[42px] rounded-xl hover:bg-white/10 flex items-center justify-center"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-5 space-y-5 pb-16">
        {view === 'profile' ? (
          <RiderProfileView
            settings={settings}
            alarmSettings={alarmSettings}
            onBack={backToHomeView}
            onCallShop={handleCallShop}
            onRequestLogout={() => setShowLogoutConfirm(true)}
            onToast={showToast}
          />
        ) : (
          <>
            {/* 1. Cash in Hand & Handover to Admin Card */}
            <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-bold text-[#54656F] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#075E54] shrink-0" />
                    {counts.pendingHandoverAmount > 0
                      ? tr('হাতে থাকা নতুন ক্যাশ (আগের পেন্ডিং বাদে)', 'New Cash in Hand (excl. pending)')
                      : tr('আমার কাছে থাকা ক্যাশ (হিসাব)', 'My Cash in Hand')}
                  </p>
                  <p className="text-3xl font-extrabold text-[#075E54] tabular-nums">
                    {taka(counts.cashInHand)}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#54656F] tabular-nums">
                    <span>
                      {tr(
                        `মোট জমা গৃহীত: ${taka(counts.acceptedHandoverAmount)}`,
                        `Total accepted by admin: ${taka(counts.acceptedHandoverAmount)}`
                      )}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#075E54]">
                      <Banknote className="w-3.5 h-3.5 shrink-0" />
                      {tr(
                        `সংগ্রহযোগ্য: ${taka(counts.cashToCollect)}`,
                        `To collect: ${taka(counts.cashToCollect)}`
                      )}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={counts.cashInHand <= 0}
                  onClick={handleOpenHandoverModal}
                  className="min-h-[46px] px-4 rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm flex items-center gap-2 transition-colors shadow-sm disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                  {counts.cashInHand <= 0 && counts.pendingHandoverAmount > 0
                    ? tr('নতুন ক্যাশ নেই', 'No new cash')
                    : tr('ক্যাশ বুঝিয়ে দিলাম', 'Cash Handed Over')}
                </button>
              </div>

              {counts.pendingHandoverAmount > 0 && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2">
                  <Clock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                  <div className="space-y-0.5 leading-snug">
                    <p className="font-bold tabular-nums">
                      {tr(
                        `পেন্ডিং: ${taka(counts.pendingHandoverAmount)} (${num(counts.pendingCount)}টি অনুরোধ)`,
                        `Pending: ${taka(counts.pendingHandoverAmount)} (${num(counts.pendingCount)} request(s))`
                      )}
                    </p>
                    <p className="text-[11px] text-amber-800">
                      {tr(
                        'অ্যাডমিন এক্সেপ্ট না করা পর্যন্ত এই টাকা পেন্ডিংয়েই আলাদা থাকবে। নতুন ডেলিভারি করলে তার ক্যাশ উপরে নতুনভাবে যোগ হবে।',
                        'This amount stays separate in Pending until Admin accepts. New deliveries will add separately to New Cash above.'
                      )}
                    </p>
                  </div>
                </div>
              )}

              {cashSchemaMissing && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  {tr(
                    'অ্যাডমিনকে Supabase SQL Editor-এ supabase_rider_cash_migration.sql ফাইলটি একবার Run করতে বলুন।',
                    'Ask Admin to run supabase_rider_cash_migration.sql once in Supabase SQL Editor.'
                  )}
                </div>
              )}

              {cashHandovers.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-bold text-[#54656F]">
                    {tr('সাম্প্রতিক ক্যাশ জমার ইতিহাস', 'Recent Cash Handovers')}
                  </p>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
                    {cashHandovers.slice(0, 6).map((h) => (
                      <div
                        key={h.id}
                        className="rounded-2xl bg-[#F6F8F7] border border-slate-200/80 px-3.5 py-2.5 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#111B21] tabular-nums">
                            {taka(h.amount)}
                          </p>
                          <p className="text-[11px] text-[#54656F]">{time(h.createdAt)}</p>
                          {h.note && <p className="text-[11px] text-[#111B21] truncate">{h.note}</p>}
                          {h.adminNote && (
                            <p className="text-[11px] text-[#075E54] font-semibold truncate">
                              {tr('অ্যাডমিন', 'Admin')}: {h.adminNote}
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg ${
                            h.status === 'accepted'
                              ? 'bg-emerald-100 text-emerald-800'
                              : h.status === 'rejected'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {h.status === 'accepted' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : h.status === 'rejected' ? (
                            <XCircle className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {h.status === 'accepted'
                            ? tr('গৃহীত', 'Accepted')
                            : h.status === 'rejected'
                            ? tr('বাতিল', 'Rejected')
                            : tr('অপেক্ষায়', 'Pending')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 2. Four Clickable Summary Cards */}
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                {
                  key: 'accepted' as const,
                  label: tr('অ্যাসাইন (বাকি)', 'Assigned (Pending)'),
                  count: counts.accepted,
                  sub: tr('তালিকা দেখুন →', 'View list →'),
                  activeClass: 'bg-[#E8F5E9] border-[#075E54] ring-2 ring-[#075E54]/20',
                  idleClass: 'bg-white border-slate-200 hover:border-[#128C7E]/50',
                  labelClass: 'text-[#54656F]',
                  numClass: 'text-[#111B21]',
                  subClass: 'text-[#075E54]',
                },
                {
                  key: 'on_the_way' as const,
                  label: tr('ডেলিভারির পথে', 'On the Way'),
                  count: counts.onTheWay,
                  sub: tr('তালিকা দেখুন →', 'View list →'),
                  activeClass: 'bg-teal-50 border-[#128C7E] ring-2 ring-[#128C7E]/25',
                  idleClass: 'bg-white border-slate-200 hover:border-[#128C7E]/50',
                  labelClass: 'text-[#54656F]',
                  numClass: 'text-[#128C7E]',
                  subClass: 'text-[#128C7E]',
                },
                {
                  key: 'delivered' as const,
                  label: tr('সম্পন্ন (দিয়েছি)', 'Delivered'),
                  count: counts.deliveredCount,
                  sub: tr(`আজ: ${taka(counts.deliveredTodayAmount)}`, `Today: ${taka(counts.deliveredTodayAmount)}`),
                  activeClass: 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-500/25',
                  idleClass: 'bg-white border-slate-200 hover:border-emerald-300',
                  labelClass: 'text-emerald-800',
                  numClass: 'text-emerald-800',
                  subClass: 'text-emerald-700',
                },
                {
                  key: 'cancelled' as const,
                  label: tr('বাতিল / প্রত্যাখ্যাত', 'Cancelled / Rejected'),
                  count: counts.cancelledCount,
                  sub: tr('আইডি দেখুন →', 'View IDs →'),
                  activeClass: 'bg-red-50 border-red-500 ring-2 ring-red-400/25',
                  idleClass: 'bg-white border-slate-200 hover:border-red-300',
                  labelClass: 'text-red-800',
                  numClass: 'text-red-700',
                  subClass: 'text-red-700',
                },
              ].map((card) => {
                const isActive = filter === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => switchFilter(card.key)}
                    aria-pressed={isActive}
                    className={`rounded-3xl border p-4 space-y-1 text-left transition-all active:scale-[0.98] ${
                      isActive ? card.activeClass : card.idleClass
                    }`}
                  >
                    <p className={`text-xs font-semibold leading-tight ${card.labelClass}`}>
                      {card.label}
                    </p>
                    <p className={`text-2xl font-extrabold tabular-nums ${card.numClass}`}>
                      {tr(`${num(card.count)}টি`, num(card.count))}
                    </p>
                    <p className={`text-[11px] font-bold tabular-nums ${card.subClass}`}>
                      {card.sub}
                    </p>
                  </button>
                );
              })}
            </section>

            {loadError && (
              <div className="bg-red-50 border border-red-200 rounded-3xl p-5 text-sm text-red-900 space-y-2">
                <p className="font-bold">{tr('ডেলিভারি তালিকা লোড করা যায়নি', 'Could not load deliveries')}</p>
                <p>{loadError}</p>
              </div>
            )}

            {/* 3. Horizontal Snap-Scroll Order Sections */}
            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="bg-white rounded-3xl border border-slate-200 p-5 h-44 animate-pulse" />
                ))}
              </div>
            ) : (
              <div
                ref={horizontalTrackRef}
                onScroll={handleTrackScroll}
                className="flex overflow-x-auto snap-x snap-mandatory items-start no-scrollbar w-full"
              >
                {RIDER_SECTIONS.map((sec, secIdx) => {
                  const list = ordersBySection[sec.key];
                  const isActive = filter === sec.key;
                  const prevKey = secIdx > 0 ? RIDER_SECTIONS[secIdx - 1].key : null;
                  const nextKey =
                    secIdx < RIDER_SECTIONS.length - 1 ? RIDER_SECTIONS[secIdx + 1].key : null;
                  const isCompact = sec.key === 'delivered' || sec.key === 'cancelled';

                  return (
                    <section
                      key={sec.key}
                      className={`w-full shrink-0 snap-start snap-always space-y-3 ${
                        !isActive ? 'max-h-[280px] overflow-hidden' : ''
                      }`}
                    >
                      {/* Section Header with Chevron Navigation */}
                      <div className="flex items-center justify-between gap-2 px-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <h2 className="text-base sm:text-lg font-bold text-[#111B21] truncate">
                            {tr(sec.titleBn, sec.titleEn)}
                          </h2>
                          <span
                            className={`text-xs font-bold px-2 py-0.5 rounded-lg tabular-nums shrink-0 ${
                              sec.key === 'cancelled'
                                ? 'bg-red-100 text-red-800'
                                : sec.key === 'delivered'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-[#E8F5E9] text-[#075E54]'
                            }`}
                          >
                            {num(list.length)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!prevKey}
                            onClick={() => prevKey && switchFilter(prevKey)}
                            aria-label={tr('আগের সেকশন', 'Previous section')}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#111B21] flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                          >
                            <ChevronLeft className="w-5 h-5" />
                          </button>
                          <button
                            type="button"
                            disabled={!nextKey}
                            onClick={() => nextKey && switchFilter(nextKey)}
                            aria-label={tr('পরের সেকশন', 'Next section')}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#111B21] flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                          >
                            <ChevronRight className="w-5 h-5" />
                          </button>
                        </div>
                      </div>

                      {list.length === 0 ? (
                        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
                          {sec.key === 'cancelled' ? (
                            <XCircle className="w-10 h-10 text-slate-300 mx-auto" />
                          ) : sec.key === 'delivered' ? (
                            <CheckCircle2 className="w-10 h-10 text-slate-300 mx-auto" />
                          ) : (
                            <Truck className="w-10 h-10 text-slate-300 mx-auto" />
                          )}
                          <p className="text-base font-bold text-[#111B21]">
                            {tr(sec.emptyBn, sec.emptyEn)}
                          </p>
                          <p className="text-xs text-[#54656F]">
                            {tr(
                              'অর্ডার আপডেট হলে এখানে সাথে সাথে চলে আসবে।',
                              'Order updates will appear here automatically.'
                            )}
                          </p>
                        </div>
                      ) : isCompact ? (
                        <div className="space-y-2.5">
                          {list.map((order) => {
                            const isCancelled = sec.key === 'cancelled';
                            return (
                              <button
                                key={order.id}
                                type="button"
                                onClick={() => {
                                  setDetailMapOpen(false);
                                  setDetailOrderId(order.id);
                                }}
                                className={`w-full text-left bg-white hover:bg-slate-50 rounded-2xl border px-4 py-3.5 flex items-start justify-between gap-3 transition-all active:scale-[0.99] shadow-sm ${
                                  isCancelled
                                    ? 'border-red-200 hover:border-red-300'
                                    : 'border-slate-200 hover:border-[#128C7E]/50'
                                }`}
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`text-sm sm:text-base font-bold tabular-nums ${
                                        isCancelled ? 'text-red-700' : 'text-[#075E54]'
                                      }`}
                                    >
                                      {order.orderNumber}
                                    </span>
                                    <span className="text-slate-300">·</span>
                                    <span className="text-sm font-bold text-[#111B21] truncate">
                                      {order.customerName}
                                    </span>
                                    {isCancelled && (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-red-100 text-red-800">
                                        {statusLabel(order.status)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-[#54656F] flex items-start gap-1 leading-snug">
                                    <MapPin
                                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                        isCancelled ? 'text-red-600' : 'text-[#075E54]'
                                      }`}
                                    />
                                    <span className="line-clamp-1">{order.addressText}</span>
                                  </p>
                                  {isCancelled && order.cancelReason && (
                                    <p className="text-xs text-red-800 bg-red-50 border border-red-100 rounded-xl px-2.5 py-1.5 leading-snug">
                                      <span className="font-bold">
                                        {tr('কারণ', 'Reason')}:
                                      </span>{' '}
                                      {order.cancelReason}
                                    </p>
                                  )}
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                  <span
                                    className={`text-sm sm:text-base font-extrabold tabular-nums ${
                                      isCancelled ? 'text-red-700' : 'text-[#075E54]'
                                    }`}
                                  >
                                    {taka(order.total)}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                                      isCancelled ? 'text-red-700' : 'text-[#075E54]'
                                    }`}
                                  >
                                    {tr('আরও বিস্তারিত', 'More details')}
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {list.map((order) => {
                            const isMapOpen = expandedMapId === order.id;
                            const busy = busyId === order.id;
                            return (
                              <article
                                key={order.id}
                                className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4"
                              >
                                {/* Header */}
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <h3 className="text-lg font-bold text-[#111B21] tabular-nums">
                                        {order.orderNumber}
                                      </h3>
                                      <span aria-hidden="true" className="text-slate-300">·</span>
                                      <span className="text-sm font-bold text-[#075E54]">
                                        {statusLabel(order.status)}
                                      </span>
                                    </div>
                                    <p className="text-xs text-[#54656F] mt-0.5">
                                      {time(order.createdAt)} · {slotLabel(order.deliverySlot)}
                                    </p>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <p className="text-2xl font-bold text-[#075E54] tabular-nums">
                                      {taka(order.total)}
                                    </p>
                                    <p className="text-[11px] font-semibold text-[#54656F]">
                                      {order.paymentMethod === 'cod'
                                        ? tr('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')
                                        : order.paymentMethod.toUpperCase()}
                                    </p>
                                  </div>
                                </div>

                                {/* Customer Info */}
                                <div className="p-4 rounded-2xl bg-[#F6F8F7] space-y-3">
                                  <div className="space-y-1">
                                    <p className="font-bold text-[#111B21] text-base">
                                      {order.customerName}
                                    </p>
                                    <p className="text-sm text-[#54656F] tabular-nums">
                                      {order.customerPhone}
                                    </p>
                                    <p className="text-sm text-[#111B21] leading-snug flex items-start gap-1.5 pt-0.5">
                                      <MapPin className="w-4 h-4 text-[#075E54] shrink-0 mt-0.5" />
                                      <span>{order.addressText}</span>
                                    </p>
                                  </div>

                                  <div className="grid grid-cols-3 gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCallTarget({
                                          name: order.customerName,
                                          roleLabel: tr('কাস্টমার', 'Customer'),
                                          phone: order.customerPhone,
                                          whatsapp: order.customerPhone,
                                          message: tr(
                                            `আসসালামু আলাইকুম ${order.customerName}, আমি সবজিওয়ালার ডেলিভারি রাইডার (${profile?.name || ''})। আপনার অর্ডার ${order.orderNumber} নিয়ে আসছি।`,
                                            `Assalamu Alaikum ${order.customerName}, I am your Sobjiwala delivery rider (${profile?.name || ''}). I am coming with order ${order.orderNumber}.`
                                          ),
                                          orderChat: {
                                            orderId: order.id,
                                            orderNumber: order.orderNumber,
                                            currentRole: 'rider',
                                            counterpartName: order.customerName,
                                            canSend:
                                              order.status === 'accepted' ||
                                              order.status === 'on_the_way',
                                            initialTab: 'call',
                                          },
                                        })
                                      }
                                      className="min-h-[46px] rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[#111B21] font-bold text-xs flex items-center justify-center gap-1"
                                    >
                                      <Phone className="w-4 h-4 text-[#075E54]" />
                                      {tr('কল', 'Call')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCallTarget({
                                          name: order.customerName,
                                          roleLabel: tr('কাস্টমার', 'Customer'),
                                          phone: order.customerPhone,
                                          whatsapp: order.customerPhone,
                                          message: tr(
                                            `আসসালামু আলাইকুম ${order.customerName}, আমি সবজিওয়ালার ডেলিভারি রাইডার (${profile?.name || ''})। আপনার অর্ডার ${order.orderNumber} নিয়ে আসছি।`,
                                            `Assalamu Alaikum ${order.customerName}, I am your Sobjiwala delivery rider (${profile?.name || ''}). I am coming with order ${order.orderNumber}.`
                                          ),
                                          orderChat: {
                                            orderId: order.id,
                                            orderNumber: order.orderNumber,
                                            currentRole: 'rider',
                                            counterpartName: order.customerName,
                                            canSend:
                                              order.status === 'accepted' ||
                                              order.status === 'on_the_way',
                                            initialTab: 'chat',
                                          },
                                        })
                                      }
                                      className="relative min-h-[46px] rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-xs flex items-center justify-center gap-1 shadow-sm"
                                    >
                                      <MessageSquareText className="w-4 h-4" />
                                      {tr('চ্যাট', 'Chat')}
                                      {(unreadByOrder[order.id]?.total || 0) > 0 && (
                                        <span className="min-w-[19px] h-[19px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shadow-sm">
                                          {num(unreadByOrder[order.id].total)}
                                        </span>
                                      )}
                                    </button>
                                    <a
                                      href={buildWhatsAppLink(
                                        order.customerPhone,
                                        tr(
                                          `আসসালামু আলাইকুম ${order.customerName}, আমি সবজিওয়ালার ডেলিভারি রাইডার (${profile?.name || ''})। আপনার অর্ডার ${order.orderNumber} নিয়ে আসছি।`,
                                          `Assalamu Alaikum ${order.customerName}, I am your Sobjiwala delivery rider (${profile?.name || ''}). I am coming with order ${order.orderNumber}.`
                                        )
                                      )}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[46px] rounded-xl bg-[#E8F5E9] text-[#075E54] font-bold text-xs flex items-center justify-center gap-1"
                                    >
                                      <MessageCircle className="w-4 h-4" />
                                      {tr('হোয়াটসঅ্যাপ', 'WA')}
                                    </a>
                                  </div>
                                </div>

                                {/* Map + Navigate */}
                                <div className="space-y-2.5">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedMapId(isMapOpen ? null : order.id)}
                                    className="text-sm font-semibold text-[#128C7E] hover:underline flex items-center gap-1.5"
                                  >
                                    <MapPin className="w-4 h-4" />
                                    {isMapOpen
                                      ? tr('ম্যাপ লুকান', 'Hide map')
                                      : tr(
                                          'ম্যাপ ও Google Maps নেভিগেশন খুলুন',
                                          'Open Map & Google Maps Navigation'
                                        )}
                                  </button>
                                  {isMapOpen && (
                                    <LocationMap
                                      lat={order.lat}
                                      lng={order.lng}
                                      readonly
                                      showNavigateButton
                                      heightClass="h-52"
                                    />
                                  )}
                                </div>

                                {/* Items list */}
                                <div className="border-t border-slate-100 pt-3 space-y-1.5 text-sm">
                                  {order.items.map((item, idx) =>
                                    isQuickListItem(item) ? (
                                      <div key={`${item.productId}-${idx}`} className="space-y-2 rounded-2xl bg-[#F4FBF6] border border-[#075E54]/20 p-3">
                                        <div className="flex justify-between gap-2 items-center">
                                          <span className="font-bold text-[#075E54]">
                                            {tr('কুইক লিস্ট অর্ডার', 'Quick List Order')}
                                          </span>
                                          <span className="font-semibold text-[#075E54] tabular-nums shrink-0">
                                            {item.lineTotal > 0 ? taka(item.lineTotal) : tr('বিল বাকি', 'Bill pending')}
                                          </span>
                                        </div>
                                        {item.quickListText && (
                                          <p className="text-xs text-[#111B21] whitespace-pre-wrap bg-white rounded-xl p-2 border border-slate-200">
                                            {item.quickListText}
                                          </p>
                                        )}
                                        {item.quickListVoiceUrl && (
                                          <VoiceNotePlayer src={item.quickListVoiceUrl} compact />
                                        )}
                                        {item.quickListImageUrl && (
                                          <img
                                            src={item.quickListImageUrl}
                                            alt={tr('বাজারের লিস্ট', 'Shopping list')}
                                            className="w-full max-h-48 object-contain rounded-xl border border-slate-200 bg-white"
                                          />
                                        )}
                                      </div>
                                    ) : (
                                      <div key={`${item.productId}-${idx}`} className="flex justify-between gap-2 items-start">
                                        <div className="min-w-0">
                                          <span className="text-[#111B21]">
                                            <span className="font-semibold">
                                              {productName(item.productId, item.name)}
                                            </span>{' '}
                                            — {qty(item.qty, item.unit)}
                                          </span>
                                          {item.prepNote && (
                                            <p className="text-[11px] font-semibold text-amber-800">{item.prepNote}</p>
                                          )}
                                        </div>
                                        <span className="font-semibold text-[#111B21] tabular-nums shrink-0">
                                          {taka(item.lineTotal)}
                                        </span>
                                      </div>
                                    )
                                  )}
                                  {order.note && (
                                    <p className="text-sm text-amber-900 bg-amber-50 rounded-xl px-3 py-2 mt-2">
                                      {tr('কাস্টমারের নোট', 'Customer note')}: {order.note}
                                    </p>
                                  )}
                                </div>

                                {/* Primary Action */}
                                {order.status === 'accepted' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleDispatch(order)}
                                    className="w-full min-h-[54px] rounded-2xl bg-[#128C7E] hover:bg-[#0e7468] text-white font-bold text-base flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                                  >
                                    <Truck className="w-5 h-5" />
                                    {busy
                                      ? tr('আপডেট হচ্ছে...', 'Updating...')
                                      : tr('পণ্য নিয়ে বের হয়েছি', 'Start Delivery')}
                                  </button>
                                )}

                                {order.status === 'on_the_way' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmDeliverOrder(order)}
                                    className="w-full min-h-[54px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-base flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                                  >
                                    <PackageCheck className="w-5 h-5" />
                                    {tr('ডেলিভারি সম্পন্ন করুন', 'Mark as Delivered')}
                                  </button>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* Confirm Delivery Modal */}
      {confirmDeliverOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setConfirmDeliverOrder(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-3xl p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-xl font-bold text-[#111B21]">
              {tr('ডেলিভারি নিশ্চিত করবেন?', 'Confirm delivery?')}
            </h3>
            <p className="text-sm text-[#54656F] leading-relaxed">
              {tr('অর্ডার', 'Order')}{' '}
              <span className="font-bold text-[#111B21]">{confirmDeliverOrder.orderNumber}</span>{' '}
              — {confirmDeliverOrder.customerName}
              {tr('-এর কাছে পৌঁছে দেওয়া হয়েছে এবং ', ' has received the order and ')}
              <span className="font-bold text-[#075E54] tabular-nums">
                {taka(confirmDeliverOrder.total)}
              </span>{' '}
              {confirmDeliverOrder.paymentMethod === 'cod'
                ? tr('ক্যাশ বুঝে নিয়েছেন?', 'cash was collected?')
                : tr('বুঝিয়ে দিয়েছেন?', 'was handed over?')}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeliverOrder(null)}
                className="min-h-[48px] rounded-2xl bg-slate-100 text-[#111B21] font-semibold"
              >
                {tr('না, এখনও বাকি', 'Not yet')}
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeliverOrder.id}
                onClick={handleConfirmDelivered}
                className="min-h-[48px] rounded-2xl bg-emerald-700 text-white font-bold disabled:opacity-60"
              >
                {tr('হ্যাঁ, সম্পন্ন হয়েছে', 'Yes, Delivered')}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />

      {/* Cash Handover Modal */}
      {showHandoverModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center p-4 pt-12 sm:pt-16"
          onClick={() => setShowHandoverModal(false)}
        >
          <form
            onSubmit={handleSubmitCashHandover}
            className="w-full max-w-sm bg-white rounded-3xl p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-[#111B21] flex items-center gap-2">
                <Wallet className="w-5 h-5 text-[#075E54]" />
                {tr('অ্যাডমিনকে ক্যাশ বুঝিয়ে দিলাম', 'Hand Over Cash to Admin')}
              </h3>
              <p className="text-xs text-[#54656F] leading-snug">
                {counts.pendingHandoverAmount > 0
                  ? tr(
                      `আগের ${taka(counts.pendingHandoverAmount)} পেন্ডিংয়ে আলাদা আছে। এখন শুধু নতুন ${taka(counts.cashInHand)} আলাদা অনুরোধ হিসেবে পাঠানো যাবে।`,
                      `Previous ${taka(counts.pendingHandoverAmount)} stays separate in Pending. Submit only your new ${taka(counts.cashInHand)} as a new request.`
                    )
                  : tr(
                      `আপনার হাতে হিসাব অনুযায়ী ক্যাশ আছে ${taka(counts.cashInHand)}। জমা দেওয়ার পর অ্যাডমিন এক্সেপ্ট করবেন।`,
                      `Cash in hand: ${taka(counts.cashInHand)}. Admin will confirm once received.`
                    )}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#111B21]">
                {tr('কত টাকা দিয়েছেন? (৳)', 'Amount handed over (BDT)')}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.max(1, counts.cashInHand)}
                step={1}
                required
                value={handoverAmountInput}
                onChange={(e) => setHandoverAmountInput(e.target.value)}
                placeholder={tr('যেমন: 1200', 'e.g. 1200')}
                className="w-full min-h-[48px] px-4 rounded-2xl border border-slate-300 text-lg font-bold text-[#075E54] focus:border-[#128C7E] focus:outline-none tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#111B21]">
                {tr('নোট (ঐচ্ছিক)', 'Note (optional)')}
              </label>
              <input
                type="text"
                value={handoverNote}
                onChange={(e) => setHandoverNote(e.target.value)}
                placeholder={tr('যেমন: দোকানে হাতে হাতে দিয়েছি / বিকাশে পাঠিয়েছি', 'e.g. Handed over at shop')}
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm focus:border-[#128C7E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowHandoverModal(false)}
                className="min-h-[48px] rounded-2xl bg-slate-100 text-[#111B21] font-semibold"
              >
                {tr('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submittingHandover}
                className="min-h-[48px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold disabled:opacity-60"
              >
                {submittingHandover
                  ? tr('পাঠানো হচ্ছে...', 'Sending...')
                  : tr('জমা দিলাম', 'Submit')}
              </button>
            </div>
          </form>
        </div>
      )}

      {detailOrder &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[2px] flex items-start sm:items-center justify-center p-3 sm:p-4 pt-6 sm:pt-4 overflow-y-auto overscroll-contain animate-fade-in"
            onClick={() => setDetailOrderId(null)}
          >
            <div
              className="w-full max-w-md max-h-[90vh] bg-white rounded-3xl overflow-hidden shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold text-[#111B21] tabular-nums">
                      {detailOrder.orderNumber}
                    </h3>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                        detailOrder.status === 'cancelled' || detailOrder.status === 'rejected'
                          ? 'bg-red-100 text-red-800'
                          : detailOrder.status === 'delivered'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-[#E8F5E9] text-[#075E54]'
                      }`}
                    >
                      {statusLabel(detailOrder.status)}
                    </span>
                  </div>
                  <p className="text-xs text-[#54656F] mt-0.5">
                    {time(detailOrder.deliveredAt || detailOrder.updatedAt || detailOrder.createdAt)} ·{' '}
                    {slotLabel(detailOrder.deliverySlot)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailOrderId(null)}
                  aria-label={tr('বন্ধ করুন', 'Close')}
                  className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#111B21] flex items-center justify-center shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Modal Body */}
              <div className="p-5 overflow-y-auto overscroll-contain space-y-4">
                {detailOrder.cancelReason && (
                  <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-900 space-y-0.5">
                    <p className="text-xs font-bold text-red-800">
                      {tr('বাতিলের / প্রত্যাখ্যানের কারণ', 'Cancellation / Rejection Reason')}
                    </p>
                    <p>{detailOrder.cancelReason}</p>
                  </div>
                )}

                <div className="flex items-center justify-between bg-[#E8F5E9] border border-[#128C7E]/25 rounded-2xl px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-[#075E54]">
                      {detailOrder.status === 'cancelled' || detailOrder.status === 'rejected'
                        ? tr('অর্ডারের বিল', 'Order Amount')
                        : tr('ডেলিভারি বিল', 'Delivered Amount')}
                    </p>
                    <p className="text-[11px] text-[#54656F]">
                      {detailOrder.paymentMethod === 'cod'
                        ? tr('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')
                        : detailOrder.paymentMethod.toUpperCase()}
                    </p>
                  </div>
                  <p className="text-2xl font-extrabold text-[#075E54] tabular-nums">
                    {taka(detailOrder.total)}
                  </p>
                </div>

                {/* Customer Info */}
                <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-slate-200/80 space-y-3">
                  <div className="space-y-1">
                    <p className="font-bold text-[#111B21] text-base">{detailOrder.customerName}</p>
                    <p className="text-sm text-[#54656F] tabular-nums">{detailOrder.customerPhone}</p>
                    <p className="text-sm text-[#111B21] leading-snug flex items-start gap-1.5 pt-0.5">
                      <MapPin className="w-4 h-4 text-[#075E54] shrink-0 mt-0.5" />
                      <span>{detailOrder.addressText}</span>
                    </p>
                  </div>

                  {detailOrder.status === 'accepted' || detailOrder.status === 'on_the_way' ? (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCallTarget({
                            name: detailOrder.customerName,
                            roleLabel: tr('কাস্টমার', 'Customer'),
                            phone: detailOrder.customerPhone,
                            whatsapp: detailOrder.customerPhone,
                            message: tr(
                              `আসসালামু আলাইকুম ${detailOrder.customerName}, আপনার অর্ডার ${detailOrder.orderNumber} সম্পর্কে কথা বলতে চাই।`,
                              `Assalamu Alaikum ${detailOrder.customerName}, calling regarding order ${detailOrder.orderNumber}.`
                            ),
                            orderChat: {
                              orderId: detailOrder.id,
                              orderNumber: detailOrder.orderNumber,
                              currentRole: 'rider',
                              counterpartName: detailOrder.customerName,
                              canSend: true,
                              initialTab: 'call',
                            },
                          })
                        }
                        className="min-h-[42px] rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[#111B21] font-bold text-xs flex items-center justify-center gap-1"
                      >
                        <Phone className="w-4 h-4 text-[#075E54]" />
                        {tr('কল', 'Call')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCallTarget({
                            name: detailOrder.customerName,
                            roleLabel: tr('কাস্টমার', 'Customer'),
                            phone: detailOrder.customerPhone,
                            whatsapp: detailOrder.customerPhone,
                            message: tr(
                              `আসসালামু আলাইকুম ${detailOrder.customerName}, আপনার অর্ডার ${detailOrder.orderNumber} সম্পর্কে কথা বলতে চাই।`,
                              `Assalamu Alaikum ${detailOrder.customerName}, regarding order ${detailOrder.orderNumber}.`
                            ),
                            orderChat: {
                              orderId: detailOrder.id,
                              orderNumber: detailOrder.orderNumber,
                              currentRole: 'rider',
                              counterpartName: detailOrder.customerName,
                              canSend: true,
                              initialTab: 'chat',
                            },
                          })
                        }
                        className="relative min-h-[42px] rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-xs flex items-center justify-center gap-1 shadow-sm"
                      >
                        <MessageSquareText className="w-4 h-4" />
                        {tr('চ্যাট', 'Chat')}
                        {(unreadByOrder[detailOrder.id]?.total || 0) > 0 && (
                          <span className="min-w-[19px] h-[19px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shadow-sm">
                            {num(unreadByOrder[detailOrder.id].total)}
                          </span>
                        )}
                      </button>
                      <a
                        href={buildWhatsAppLink(
                          detailOrder.customerPhone,
                          tr(
                            `আসসালামু আলাইকুম ${detailOrder.customerName}, আপনার অর্ডার ${detailOrder.orderNumber} সম্পর্কে কথা বলতে চাই।`,
                            `Assalamu Alaikum ${detailOrder.customerName}, regarding order ${detailOrder.orderNumber}.`
                          )
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] rounded-xl bg-[#E8F5E9] text-[#075E54] font-bold text-xs flex items-center justify-center gap-1"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {tr('হোয়াটসঅ্যাপ', 'WA')}
                      </a>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#54656F] bg-white/80 border border-slate-200 rounded-xl px-3 py-2 text-center font-medium">
                      {tr(
                        'অর্ডার শেষ বা বাতিল হওয়ায় কাস্টমারের সাথে কল ও চ্যাট বন্ধ রাখা হয়েছে।',
                        'Calling and chat are closed because this order is completed or cancelled.'
                      )}
                    </p>
                  )}
                </div>

                {/* Map Toggle */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setDetailMapOpen((v) => !v)}
                    className="text-sm font-semibold text-[#128C7E] hover:underline flex items-center gap-1.5"
                  >
                    <MapPin className="w-4 h-4" />
                    {detailMapOpen
                      ? tr('ম্যাপ লুকান', 'Hide map')
                      : tr('ম্যাপ ও Google Maps নেভিগেশন খুলুন', 'Open Map & Google Maps Navigation')}
                  </button>
                  {detailMapOpen && (
                    <LocationMap
                      lat={detailOrder.lat}
                      lng={detailOrder.lng}
                      readonly
                      showNavigateButton
                      heightClass="h-48"
                    />
                  )}
                </div>

                {/* Items List */}
                <div className="bg-[#F6F8F7] rounded-2xl p-4 space-y-2 text-sm">
                  <p className="text-xs font-bold text-[#54656F]">
                    {tr('পণ্যের তালিকা', 'Items')} ({num(detailOrder.items.length)})
                  </p>
                  {detailOrder.items.map((item, idx) =>
                    isQuickListItem(item) ? (
                      <div key={`${item.productId}-${idx}`} className="space-y-2 rounded-2xl bg-[#F4FBF6] border border-[#075E54]/20 p-3">
                        <div className="flex justify-between gap-2 items-center">
                          <span className="font-bold text-[#075E54]">
                            {tr('কুইক লিস্ট অর্ডার', 'Quick List Order')}
                          </span>
                          <span className="font-semibold text-[#075E54] tabular-nums shrink-0">
                            {item.lineTotal > 0 ? taka(item.lineTotal) : tr('বিল বাকি', 'Bill pending')}
                          </span>
                        </div>
                        {item.quickListText && (
                          <p className="text-xs text-[#111B21] whitespace-pre-wrap bg-white rounded-xl p-2 border border-slate-200">
                            {item.quickListText}
                          </p>
                        )}
                        {item.quickListVoiceUrl && (
                          <VoiceNotePlayer src={item.quickListVoiceUrl} compact />
                        )}
                        {item.quickListImageUrl && (
                          <img
                            src={item.quickListImageUrl}
                            alt={tr('বাজারের লিস্ট', 'Shopping list')}
                            className="w-full max-h-48 object-contain rounded-xl border border-slate-200 bg-white"
                          />
                        )}
                      </div>
                    ) : (
                      <div key={`${item.productId}-${idx}`} className="flex justify-between gap-2 items-start">
                        <div className="min-w-0">
                          <span className="text-[#111B21]">
                            <span className="font-semibold">{productName(item.productId, item.name)}</span> —{' '}
                            {qty(item.qty, item.unit)}
                          </span>
                          {item.prepNote && (
                            <p className="text-[11px] font-semibold text-amber-800">{item.prepNote}</p>
                          )}
                        </div>
                        <span className="font-semibold text-[#111B21] tabular-nums shrink-0">
                          {taka(item.lineTotal)}
                        </span>
                      </div>
                    )
                  )}
                  {detailOrder.note && (
                    <p className="text-xs text-amber-900 bg-amber-50 rounded-xl px-3 py-2 mt-2">
                      {tr('কাস্টমারের নোট', 'Customer note')}: {detailOrder.note}
                    </p>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-4 pt-2 border-t border-slate-100 shrink-0 bg-white">
                <button
                  type="button"
                  onClick={() => setDetailOrderId(null)}
                  className="w-full min-h-[46px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm"
                >
                  {tr('বন্ধ করুন', 'Close')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {showLogoutConfirm && (
        <LogoutConfirmModal
          roleLabel={tr('রাইডার অ্যাপ', 'Rider App')}
          onConfirm={logout}
          onClose={() => setShowLogoutConfirm(false)}
        />
      )}
      {callTarget && (
        <CallOptionsModal
          target={callTarget}
          onClose={() => setCallTarget(null)}
          onToast={showToast}
        />
      )}
      {riderAlarmQueue.length > 0 && (
        <ActiveOrderAlarmOverlay
          mode="rider"
          order={riderAlarmQueue[0]}
          extraCount={riderAlarmQueue.length - 1}
          toneId={alarmSettings.riderAlarmToneId}
          onPrimaryAction={handleAcceptAlarmDelivery}
          onMute={handleMuteRiderAlarm}
        />
      )}
      </div>
    </OrderCallProvider>
  );
};
