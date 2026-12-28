import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  BarChart3,
  Bell,
  Calculator,
  Clapperboard,
  ClipboardList,
  Copy,
  FileText,
  Gift,
  Home,
  MapPin,
  Megaphone,
  MessageSquareText,
  Package,
  PackagePlus,
  QrCode,
  RefreshCw,
  Settings,
  ShoppingBasket,
  Store,
  User as UserIcon,
  Wallet,
  PackageCheck,
  XCircle,
  TicketPercent,
  TrendingUp,
  ShoppingBag,
  FileImage,
  CalendarSync,
} from 'lucide-react';
import {
  DEFAULT_COMBOS,
  DEFAULT_PROMO,
  DEFAULT_REFERRAL_SETTINGS,
  DEFAULT_SETTINGS,
  type ComboPackage,
  type FeedbackItem,
  type Order,
  type Product,
  type PromoAd,
  type ReferralRecord,
  type ReferralSettings,
  type RiderCashHandover,
  type ShopSettings,
} from '../../types';
import {
  isSameDay,
  parseDateValue,
} from '../../utils/bengali';
import {
  getAlarmPref,
  installSilentAlarmAutoUnlock,
  playAlarmTonePreview,
  setAlarmPref,
  startAlarmSound,
  stopAlarmSound,
  subscribeAlarmPref,
  unlockAlarmAudio,
} from '../../lib/alarmAudio';
import { useAlarmSettings } from '../../hooks/useAlarmSettings';
import { ActiveOrderAlarmOverlay } from '../ActiveOrderAlarmOverlay';
import {
  buildAdminDashboardOrderPayload,
  formatDisplayEmail,
  isPermissionDeniedError,
  isSchemaMissingError,
  mapCashHandoverRow,
  mapCombosRow,
  mapFeedbackRow,
  mapOrderRow,
  mapProductRow,
  mapPromoRow,
  mapReferralRow,
  mapReferralSettingsRow,
  mergeAllSettingsRows,
  supabase,
  SUPABASE_GRANTS_FIX_SQL,
} from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { LanguageToggle } from '../LanguageToggle';
import { AdminOrdersView, type OrderFilter } from './AdminOrdersView';
import { AdminPricingView } from './AdminPricingView';
import { AdminProductsView } from './AdminProductsView';
import { AdminCombosView } from './AdminCombosView';
import { AdminPromoView } from './AdminPromoView';
import { AdminIntroView } from './AdminIntroView';
import { AdminFeedbackView } from './AdminFeedbackView';
import { AdminCashHandoversView } from './AdminCashHandoversView';
import { AdminAreasView } from './AdminAreasView';
import { AdminPoliciesView } from './AdminPoliciesView';
import { AdminReferralsView } from './AdminReferralsView';
import { AdminSettingsReportsView } from './AdminSettingsReportsView';
import { Toast, type ToastMessage, type ToastTone } from '../Toast';
import { LogoutConfirmModal } from '../LogoutConfirmModal';
import { AdminShareQRModal } from '../AppShareQRHub';
import { restoreScrollPosition, scrollToTopInstant } from '../../utils/scroll';
import { AccountsAuditPage } from '../../features/accounts-audit/AccountsAuditPage';
import { AdminCouponsView } from './AdminCouponsView';
import { AdminProfitReportView } from './AdminProfitReportView';
import { AdminPurchaseListView } from './AdminPurchaseListView';
import { AdminQuickOrdersView } from './AdminQuickOrdersView';
import { AdminAutoBasketsView } from './AdminAutoBasketsView';
import { AdminSortableCardsGrid, type AdminDashboardCardItem } from './AdminSortableCardsGrid';

const ADMIN_CARD_ORDER_STORAGE_KEY = 'sobjiwala_admin_dashboard_order_v1';

const DEFAULT_ADMIN_CARD_ORDER: string[] = [
  'orders',
  'pricing',
  'products',
  'combos',
  'promo',
  'intro',
  'feedback',
  'cash',
  'reports',
  'accounts_audit',
  'areas',
  'coupons',
  'purchase_list',
  'profit',
  'quick_orders',
  'auto_baskets',
  'policies',
  'referrals',
];

function normalizeAdminCardOrder(raw?: string[] | null): string[] {
  const valid = new Set(DEFAULT_ADMIN_CARD_ORDER);
  const seen = new Set<string>();
  const out: string[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (valid.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  for (const id of DEFAULT_ADMIN_CARD_ORDER) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

type AdminScreen =
  | 'home'
  | 'orders'
  | 'pricing'
  | 'products'
  | 'combos'
  | 'promo'
  | 'intro'
  | 'areas'
  | 'policies'
  | 'referrals'
  | 'feedback'
  | 'cash'
  | 'reports'
  | 'settings'
  | 'accounts_audit'
  | 'coupons'
  | 'profit'
  | 'purchase_list'
  | 'quick_orders'
  | 'auto_baskets';

export const AdminApp: React.FC = () => {
  const { firebaseUser, profile, authReady, logout, schemaMissing } = useAuth();
  const { tr, num, taka, shopNameText } = useLanguage();
  const uid = firebaseUser?.id;

  const [screen, setScreen] = useState<AdminScreen>('home');
  const [orderInitialFilter, setOrderInitialFilter] = useState<OrderFilter>('pending');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cashHandovers, setCashHandovers] = useState<RiderCashHandover[]>([]);
  const [cashSchemaError, setCashSchemaError] = useState('');
  const [feedbackList, setFeedbackList] = useState<FeedbackItem[]>([]);
  const [feedbackSchemaError, setFeedbackSchemaError] = useState('');
  const [feedbackSearchSeed, setFeedbackSearchSeed] = useState('');
  const [customerEmailMap, setCustomerEmailMap] = useState<Record<string, string>>({});
  const [settings, setSettings] = useState<ShopSettings>({ ...DEFAULT_SETTINGS });
  const [combos, setCombos] = useState<ComboPackage[]>(() =>
    DEFAULT_COMBOS.map((c) => ({ ...c, items: [] }))
  );
  const [promo, setPromo] = useState<PromoAd>({ ...DEFAULT_PROMO, history: [] });
  const [referralSettings, setReferralSettings] = useState<ReferralSettings>({
    ...DEFAULT_REFERRAL_SETTINGS,
  });
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [referralSchemaError, setReferralSchemaError] = useState('');
  const [permissionError, setPermissionError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [cardOrder, setCardOrder] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(ADMIN_CARD_ORDER_STORAGE_KEY);
      if (raw) return normalizeAdminCardOrder(JSON.parse(raw) as string[]);
    } catch {
      // ignore
    }
    return [...DEFAULT_ADMIN_CARD_ORDER];
  });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const knownPendingIdsRef = useRef<Set<string> | null>(null);
  const knownFeedbackIdsRef = useRef<Set<string> | null>(null);
  const knownPendingCashIdsRef = useRef<Set<string> | null>(null);
  const customerEmailMapRef = useRef<Record<string, string>>({});
  const {
    alarmSettings,
    alarmSchemaError,
    reloadAlarmSettings,
    saveAlarmSettings,
  } = useAlarmSettings(Boolean(authReady && uid));
  const alarmSettingsRef = useRef(alarmSettings);
  alarmSettingsRef.current = alarmSettings;
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;

  const [adminAlarmOn, setAdminAlarmOn] = useState<boolean>(() => getAlarmPref('admin'));
  const adminAlarmOnRef = useRef(adminAlarmOn);
  adminAlarmOnRef.current = adminAlarmOn;

  useEffect(() => subscribeAlarmPref('admin', setAdminAlarmOn), []);

  useEffect(() => {
    if (!adminAlarmOn) return;
    return installSilentAlarmAutoUnlock(adminAlarmOnRef);
  }, [adminAlarmOn]);

  const [alarmQueue, setAlarmQueue] = useState<Order[]>([]);
  const [confirmingAlarmOrder, setConfirmingAlarmOrder] = useState(false);

  const enqueueShopOrderAlarm = (incomingOrders: Order[]) => {
    if (incomingOrders.length === 0) return;
    setAlarmQueue((prev) => {
      const existing = new Set(prev.map((o) => o.id));
      const added = incomingOrders.filter((o) => !existing.has(o.id));
      return added.length > 0 ? [...added, ...prev] : prev;
    });
    const cfg = alarmSettingsRef.current;
    if (cfg.shopAlarmEnabled && adminAlarmOnRef.current) {
      void startAlarmSound({
        toneId: cfg.shopAlarmToneId,
        volume: cfg.shopAlarmVolume,
        loop: cfg.shopAlarmLoop,
      });
    }
  };

  const triggerShopSoftChime = () => {
    const cfg = alarmSettingsRef.current;
    if (!cfg.shopAlarmEnabled || !adminAlarmOnRef.current) return;
    void playAlarmTonePreview(cfg.shopAlarmToneId, cfg.shopAlarmVolume);
  };

  const handleMuteShopAlarm = () => {
    stopAlarmSound();
    setAlarmQueue([]);
  };

  const handleConfirmAlarmOrder = async (order: Order) => {
    stopAlarmSound();
    setConfirmingAlarmOrder(true);
    try {
      const nowIso = new Date().toISOString();
      const { error: orderErr } = await supabase
        .from('orders')
        .update({
          status: 'accepted',
          accepted_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', order.id);
      if (orderErr) throw orderErr;

      // Keep stock decrement consistent with AdminOrdersView.handleAcceptOrder
      const productMap = new Map<string, Product>();
      productsRef.current.forEach((p) => productMap.set(p.id, p));
      for (const item of order.items) {
        const prod = productMap.get(item.productId);
        if (prod && prod.stockQty >= 0) {
          const nextStock = Math.max(0, Number((prod.stockQty - item.qty).toFixed(2)));
          await supabase
            .from('products')
            .update({
              stock_qty: nextStock,
              is_available: nextStock > 0 ? prod.isAvailable : false,
              updated_at: nowIso,
            })
            .eq('id', prod.id);
        }
      }

      setAlarmQueue((prev) => prev.filter((o) => o.id !== order.id));
      showToast(
        tr(`অর্ডার ${order.orderNumber} কনফার্ম করা হয়েছে!`, `Order ${order.orderNumber} confirmed!`),
        'success'
      );
      openOrdersWithFilter('accepted');
    } catch (error) {
      showToast(
        (error as Error)?.message || tr('অর্ডার কনফার্ম করা যায়নি।', 'Could not confirm order.'),
        'error'
      );
    } finally {
      setConfirmingAlarmOrder(false);
    }
  };

  useEffect(() => {
    if (!alarmSettings.shopAlarmEnabled) {
      stopAlarmSound();
    }
  }, [alarmSettings.shopAlarmEnabled]);

  useEffect(() => {
    return () => {
      stopAlarmSound();
    };
  }, []);

  const showToast = (text: string, tone: ToastTone = 'success') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
  };

  const scrollMapRef = useRef<Record<string, number>>({});
  const shouldRestoreScrollRef = useRef(false);
  const suppressSaveUntilRef = useRef(0);
  const screenRef = useRef<AdminScreen>(screen);
  const screenReturnMapRef = useRef<Partial<Record<AdminScreen, AdminScreen>>>({});
  const isFirstMountRef = useRef(true);
  const adminHistoryDepthRef = useRef(0);
  const adminPoppingRef = useRef(false);
  const lastAdminHistoryKeyRef = useRef<string>('home');
  screenRef.current = screen;

  useEffect(() => {
    const onScroll = () => {
      if (Date.now() < suppressSaveUntilRef.current) return;
      scrollMapRef.current[screenRef.current] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const openScreen = (next: AdminScreen, returnTo?: AdminScreen) => {
    if (next === screen) return;
    scrollMapRef.current[screen] = window.scrollY;
    if (returnTo) {
      screenReturnMapRef.current[next] = returnTo;
    } else if (screen === 'home') {
      delete screenReturnMapRef.current[next];
    }
    shouldRestoreScrollRef.current = false;
    suppressSaveUntilRef.current = Date.now() + 240;
    setScreen(next);
  };

  const performBackFromScreen = (current: AdminScreen) => {
    const target = screenReturnMapRef.current[current] || 'home';
    delete screenReturnMapRef.current[current];
    shouldRestoreScrollRef.current = true;
    suppressSaveUntilRef.current = Date.now() + 240;
    setScreen(target);
  };

  const goBackFromScreen = (current: AdminScreen) => {
    if (
      typeof window !== 'undefined' &&
      adminHistoryDepthRef.current > 0 &&
      window.history.state &&
      typeof window.history.state === 'object' &&
      'sobjiwalaAdmin' in window.history.state
    ) {
      window.history.back();
    } else {
      performBackFromScreen(current);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (adminHistoryDepthRef.current > 0) adminHistoryDepthRef.current -= 1;
      if (screenRef.current === 'home') return;
      adminPoppingRef.current = true;
      performBackFromScreen(screenRef.current);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prev = lastAdminHistoryKeyRef.current;
    lastAdminHistoryKeyRef.current = screen;
    if (adminPoppingRef.current) {
      adminPoppingRef.current = false;
      return;
    }
    if (prev === screen) return;
    if (screen === 'home') {
      adminHistoryDepthRef.current = 0;
      return;
    }
    window.history.pushState({ sobjiwalaAdmin: screen }, '');
    adminHistoryDepthRef.current += 1;
  }, [screen]);

  useLayoutEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      scrollToTopInstant();
      const raf = window.requestAnimationFrame(scrollToTopInstant);
      return () => window.cancelAnimationFrame(raf);
    }
    suppressSaveUntilRef.current = Date.now() + 240;
    if (shouldRestoreScrollRef.current) {
      shouldRestoreScrollRef.current = false;
      const savedY = scrollMapRef.current[screen] ?? 0;
      return restoreScrollPosition(savedY);
    }
    scrollToTopInstant();
    const raf = window.requestAnimationFrame(scrollToTopInstant);
    return () => window.cancelAnimationFrame(raf);
  }, [screen]);

  // Real-time Supabase loaders & subscriptions
  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;

    const loadProducts = async () => {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('sort_order', { ascending: true })
        .limit(150);
      if (!active) return;
      if (error) {
        if (isPermissionDeniedError(error)) {
          setPermissionError(error.message || 'permission denied for table products');
        } else {
          console.warn('Admin products load error:', error.message);
          showToast(tr(`সবজি লোড হয়নি: ${error.message}`, `Products failed to load: ${error.message}`), 'error');
        }
        return;
      }
      setPermissionError('');
      if (data) {
        setProducts(data.map((row) => mapProductRow(row as Record<string, unknown>)));
      }
    };

    const loadOrders = async (alertNew: boolean) => {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);
      if (!active) return;
      if (error) {
        if (isPermissionDeniedError(error)) {
          setPermissionError((prev) => prev || error.message || 'permission denied for table orders');
        }
        return;
      }
      if (!data) return;
      const list = data.map((row) => mapOrderRow(row as Record<string, unknown>));
      const pendingIds = new Set(list.filter((o) => o.status === 'pending').map((o) => o.id));

      if (alertNew && knownPendingIdsRef.current !== null) {
        const brandNew = list.filter(
          (o) => o.status === 'pending' && !knownPendingIdsRef.current!.has(o.id)
        );
        if (brandNew.length > 0) {
          enqueueShopOrderAlarm(brandNew);
          const msg = tr(
            `নতুন অর্ডার এসেছে! (${brandNew[0].orderNumber} — ${taka(brandNew[0].total)})`,
            `New order received! (${brandNew[0].orderNumber} — ${taka(brandNew[0].total)})`
          );
          showToast(msg, 'info');
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(tr('সবজিওয়ালা — নতুন অর্ডার!', 'Sobjiwala — New Order!'), { body: msg });
          }
        }
      }
      knownPendingIdsRef.current = pendingIds;
      setOrders(list);
    };

    const loadSettings = async () => {
      const { data, error } = await supabase
        .from('settings')
        .select('*')
        .in('id', ['shop', 'promo', 'loyalty', 'store_config', 'combos', 'delivery_modes', 'policies', 'areas', 'reviews_config', 'customer_intro', 'coupons', 'product_costs', 'admin_dashboard_order']);
      if (!active) return;
      if (error) {
        if (isPermissionDeniedError(error)) {
          setPermissionError((prev) => prev || error.message || 'permission denied for table settings');
        }
        return;
      }
      if (!data) return;
      const rows = data as Array<Record<string, unknown>>;
      const merged = mergeAllSettingsRows(settings, rows);
      setSettings((prev) => mergeAllSettingsRows(prev, rows));
      if (Array.isArray(merged.adminDashboardOrder) && merged.adminDashboardOrder.length > 0) {
        const nextOrder = normalizeAdminCardOrder(merged.adminDashboardOrder);
        setCardOrder(nextOrder);
        try {
          window.localStorage.setItem(ADMIN_CARD_ORDER_STORAGE_KEY, JSON.stringify(nextOrder));
        } catch {
          // ignore
        }
      }
      const combosRow = rows.find((r) => r.id === 'combos');
      const promoRow = rows.find((r) => r.id === 'promo');
      if (combosRow) setCombos(mapCombosRow(combosRow));
      if (promoRow) setPromo(mapPromoRow(promoRow));
    };

    const loadFeedback = async (alertNew: boolean) => {
      const { data, error } = await supabase
        .from('feedback')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);
      if (!active) return;
      if (error) {
        if (isSchemaMissingError(error) || isPermissionDeniedError(error)) {
          setFeedbackSchemaError(error.message || 'feedback table missing');
        }
        return;
      }
      setFeedbackSchemaError('');
      if (!data) return;
      const list = data.map((row) => mapFeedbackRow(row as Record<string, unknown>));
      const ids = new Set(list.map((f) => f.id));

      if (alertNew && knownFeedbackIdsRef.current !== null) {
        const brandNew = list.filter((f) => !knownFeedbackIdsRef.current!.has(f.id));
        if (brandNew.length > 0) {
          const latest = brandNew[0];
          triggerShopSoftChime();
          const msg =
            latest.type === 'complaint'
              ? tr(
                  `নতুন অভিযোগ এসেছে (${latest.customerName})`,
                  `New complaint received (${latest.customerName})`
                )
              : tr(
                  `নতুন রিভিউ এসেছে (${latest.customerName})`,
                  `New review received (${latest.customerName})`
                );
          showToast(msg, 'info');
        }
      }
      knownFeedbackIdsRef.current = ids;
      setFeedbackList(list);
    };

    const loadCustomerEmails = async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email')
        .limit(500);
      if (!active || error || !data) return;
      const map: Record<string, string> = {};
      data.forEach((row) => {
        const email = formatDisplayEmail(String(row.email ?? ''));
        if (row.id && email) map[String(row.id)] = email;
      });
      customerEmailMapRef.current = map;
      setCustomerEmailMap(map);
    };

    const loadCashHandovers = async (alertNew: boolean) => {
      const { data, error } = await supabase
        .from('rider_cash_handovers')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (!active) return;
      if (error) {
        if (isSchemaMissingError(error) || isPermissionDeniedError(error)) {
          setCashSchemaError(error.message || 'rider_cash_handovers table missing');
        }
        return;
      }
      setCashSchemaError('');
      if (!data) return;
      const list = data.map((row) => mapCashHandoverRow(row as Record<string, unknown>));
      const pendingIds = new Set(list.filter((h) => h.status === 'pending').map((h) => h.id));

      if (alertNew && knownPendingCashIdsRef.current !== null) {
        const brandNew = list.filter(
          (h) => h.status === 'pending' && !knownPendingCashIdsRef.current!.has(h.id)
        );
        if (brandNew.length > 0) {
          triggerShopSoftChime();
          showToast(
            tr(
              `${brandNew[0].riderName} ${taka(brandNew[0].amount)} ক্যাশ বুঝিয়ে দিয়েছেন — গ্রহণ করুন!`,
              `${brandNew[0].riderName} handed over ${taka(brandNew[0].amount)} cash — please accept!`
            ),
            'info'
          );
        }
      }
      knownPendingCashIdsRef.current = pendingIds;
      setCashHandovers(list);
    };

    const loadReferrals = async () => {
      try {
        const [cfgRes, refRes] = await Promise.all([
          supabase.from('referral_settings').select('*').eq('id', 'default').maybeSingle(),
          supabase
            .from('referrals')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(300),
        ]);
        if (!active) return;
        if (cfgRes.error && (isSchemaMissingError(cfgRes.error) || isPermissionDeniedError(cfgRes.error))) {
          setReferralSchemaError(cfgRes.error.message || 'referral_settings table missing');
          return;
        }
        if (refRes.error && (isSchemaMissingError(refRes.error) || isPermissionDeniedError(refRes.error))) {
          setReferralSchemaError(refRes.error.message || 'referrals table missing');
          return;
        }
        setReferralSchemaError('');
        if (!cfgRes.error && cfgRes.data) {
          setReferralSettings(mapReferralSettingsRow(cfgRes.data as Record<string, unknown>));
        }
        if (!refRes.error && refRes.data) {
          setReferrals(refRes.data.map((r) => mapReferralRow(r as Record<string, unknown>)));
        }
      } catch (err) {
        if (active) setReferralSchemaError((err as Error)?.message || 'referrals load error');
      }
    };

    loadProducts();
    loadOrders(false);
    loadSettings();
    loadFeedback(false);
    loadCashHandovers(false);
    loadCustomerEmails();
    loadReferrals();

    const channel = supabase
      .channel(`admin-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        loadProducts();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, (payload) => {
        const raw = payload.new as Record<string, unknown> | undefined;
        if (!raw || !raw.id) {
          loadOrders(true);
          return;
        }
        const incoming = mapOrderRow(raw);
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === incoming.id);
          const next = [incoming, ...prev.filter((o) => o.id !== incoming.id)];
          if (!exists && incoming.status === 'pending') {
            const seen = knownPendingIdsRef.current;
            if (!seen || !seen.has(incoming.id)) {
              const updated = new Set(seen || []);
              updated.add(incoming.id);
              knownPendingIdsRef.current = updated;
              enqueueShopOrderAlarm([incoming]);
              const msg = tr(
                `নতুন অর্ডার এসেছে! (${incoming.orderNumber} — ${taka(incoming.total)})`,
                `New order received! (${incoming.orderNumber} — ${taka(incoming.total)})`
              );
              showToast(msg, 'info');
              if ('Notification' in window && Notification.permission === 'granted') {
                new Notification(tr('সবজিওয়ালা — নতুন অর্ডার!', 'Sobjiwala — New Order!'), { body: msg });
              }
            }
          }
          return next;
        });
        if (incoming.userId && !customerEmailMapRef.current[incoming.userId]) {
          loadCustomerEmails();
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, (payload) => {
        const raw = payload.new as Record<string, unknown> | undefined;
        if (!raw || !raw.id) {
          loadOrders(false);
          return;
        }
        const updated = mapOrderRow(raw);
        if (knownPendingIdsRef.current) {
          const nextSet = new Set(knownPendingIdsRef.current);
          if (updated.status === 'pending') {
            nextSet.add(updated.id);
          } else {
            nextSet.delete(updated.id);
          }
          knownPendingIdsRef.current = nextSet;
        }
        setOrders((prev) => {
          const idx = prev.findIndex((o) => o.id === updated.id);
          if (idx === -1) return [updated, ...prev];
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        });
        if (updated.status === 'delivered' || updated.status === 'cancelled') {
          loadReferrals();
        }
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'orders' }, (payload) => {
        const oldId = (payload.old as Record<string, unknown> | undefined)?.id;
        if (!oldId) return;
        const idStr = String(oldId);
        if (knownPendingIdsRef.current) {
          const nextSet = new Set(knownPendingIdsRef.current);
          nextSet.delete(idStr);
          knownPendingIdsRef.current = nextSet;
        }
        setOrders((prev) => prev.filter((o) => o.id !== idStr));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, () => {
        loadSettings();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'feedback' }, () => {
        loadFeedback(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rider_cash_handovers' }, () => {
        loadCashHandovers(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_settings' }, () => {
        loadReferrals();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referrals' }, () => {
        loadReferrals();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          loadOrders(false);
        }
      });

    const handleWakeSync = () => {
      if (document.visibilityState === 'visible') {
        loadOrders(true);
        loadSettings();
        loadFeedback(true);
        loadCashHandovers(true);
        loadReferrals();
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

  // Reminder alert for unanswered pending orders older than reminderMinutes
  useEffect(() => {
    const interval = window.setInterval(() => {
      const nowMs = Date.now();
      const thresholdMs = (settings.reminderMinutes || 10) * 60 * 1000;
      const overdue = orders.filter((o) => {
        if (o.status !== 'pending') return false;
        const d = parseDateValue(o.createdAt);
        if (!d) return false;
        return nowMs - d.getTime() >= thresholdMs;
      });
      if (overdue.length > 0) {
        triggerShopSoftChime();
        showToast(
          tr(
            `রিমাইন্ডার: ${num(overdue.length)}টি অর্ডার এখনও গ্রহণ করা হয়নি!`,
            `Reminder: ${num(overdue.length)} pending order(s) still awaiting action!`
          ),
          'error'
        );
      }
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [orders, settings.reminderMinutes, num, tr]);

  const todayStats = useMemo(() => {
    const todayOrders = orders.filter((o) => isSameDay(o.createdAt));
    const totalSales = todayOrders
      .filter((o) => o.status !== 'cancelled' && o.status !== 'rejected')
      .reduce((s, o) => s + o.total, 0);
    const pendingDelivery = orders.filter(
      (o) => o.status === 'accepted' || o.status === 'on_the_way'
    ).length;
    const newOrdersCount = orders.filter((o) => o.status === 'pending').length;
    const deliveredOrders = orders.filter((o) => o.status === 'delivered');
    const deliveredTodayCount = deliveredOrders.filter((o) =>
      isSameDay(o.deliveredAt || o.updatedAt || o.createdAt)
    ).length;
    const cancelledOrders = orders.filter(
      (o) => o.status === 'cancelled' || o.status === 'rejected'
    );
    const cancelledTodayCount = cancelledOrders.filter((o) =>
      isSameDay(o.cancelledAt || o.updatedAt || o.createdAt)
    ).length;
    const openFeedbackCount = feedbackList.filter((f) => f.status === 'open').length;
    const pendingCashList = cashHandovers.filter((h) => h.status === 'pending');
    const pendingReferralsCount = referrals.filter((r) => r.status === 'pending').length;

    return {
      todayOrdersCount: todayOrders.length,
      totalSales,
      pendingDelivery,
      newOrdersCount,
      deliveredCount: deliveredOrders.length,
      deliveredTodayCount,
      cancelledCount: cancelledOrders.length,
      cancelledTodayCount,
      openFeedbackCount,
      pendingCashCount: pendingCashList.length,
      pendingCashAmount: pendingCashList.reduce((s, h) => s + h.amount, 0),
      pendingReferralsCount,
    };
  }, [orders, feedbackList, cashHandovers, referrals]);

  const openOrdersWithFilter = (target: OrderFilter) => {
    setOrderInitialFilter(target);
    openScreen('orders');
  };

  const handleToggleShopOpen = async () => {
    try {
      const { error } = await supabase.from('settings').upsert({
        id: 'shop',
        is_open: !settings.isOpen,
        shop_name: settings.shopName,
        phone: settings.phone,
        whatsapp: settings.whatsapp,
        paid_delivery_charge: settings.paidDeliveryCharge,
        free_delivery_min_order: settings.freeDeliveryMinOrder,
        delivery_slots: settings.deliverySlots,
        price_step: settings.priceStep,
        reminder_minutes: settings.reminderMinutes,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      showToast(
        !settings.isOpen
          ? tr('দোকান এখন খোলা!', 'Shop is now open!')
          : tr('দোকান এখন বন্ধ রাখা হয়েছে।', 'Shop is now closed.'),
        !settings.isOpen ? 'success' : 'info'
      );
    } catch (error) {
      showToast((error as Error)?.message || tr('দোকানের অবস্থা বদলানো যায়নি।', 'Could not update shop status.'), 'error');
    }
  };

  const handleEnableNotifications = async () => {
    setAlarmPref('admin', true);
    setAdminAlarmOn(true);
    await unlockAlarmAudio();
    const cfg = alarmSettingsRef.current;
    void playAlarmTonePreview(cfg.shopAlarmToneId, cfg.shopAlarmVolume);
    if (!('Notification' in window)) {
      showToast(tr('অ্যালার্ম সাউন্ড চালু আছে!', 'Alarm sound is enabled!'), 'success');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast(tr('নোটিফিকেশন ও অ্যালার্ম সাউন্ড চালু হয়েছে!', 'Notifications and alarm sound enabled!'), 'success');
    } else {
      showToast(tr('ব্রাউজার নোটিফিকেশন বন্ধ, তবে অ্যালার্ম সাউন্ড চালু থাকবে।', 'Browser notifications are off, but alarm sound will still play.'), 'info');
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8F7] flex flex-col">
      <Toast toast={toast} onDismiss={() => setToast(null)} />

      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 bg-[#075E54] text-white h-14 px-3 sm:px-6 flex items-center justify-between gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => {
            if (screen !== 'home') goBackFromScreen(screen);
          }}
          className="flex items-center gap-2 whitespace-nowrap shrink-0 min-w-0"
        >
          <ShoppingBasket className="w-5 h-5 sm:w-6 sm:h-6 text-[#DCF8C6] shrink-0" />
          <span className="text-base sm:text-xl font-bold tracking-tight truncate">
            {shopNameText(settings.shopName)} {tr('অ্যাডমিন', 'Admin')}
          </span>
        </button>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <LanguageToggle variant="header" className="mr-0.5" />
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            aria-label={tr('অ্যাপ শেয়ার ও QR কোড', 'Share App & QR Codes')}
            className="min-w-[38px] sm:min-w-[44px] min-h-[38px] sm:min-h-[44px] rounded-xl hover:bg-white/10 flex items-center justify-center"
            title={tr('অ্যাপ ইনস্টল, শেয়ার ও QR কোড', 'Install, Share & QR Codes')}
          >
            <QrCode className="w-5 h-5 text-[#DCF8C6]" />
          </button>
          <button
            type="button"
            onClick={handleEnableNotifications}
            aria-label={tr('নোটিফিকেশন চালু করুন', 'Enable notifications')}
            className="min-w-[38px] sm:min-w-[44px] min-h-[38px] sm:min-h-[44px] rounded-xl hover:bg-white/10 flex items-center justify-center"
            title={tr('নতুন অর্ডার সাউন্ড ও নোটিফিকেশন টেস্ট করুন', 'Test new order sound & notifications')}
          >
            <Bell className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => (screen === 'settings' ? goBackFromScreen('settings') : openScreen('settings', screen))}
            aria-label={tr('প্রোফাইল ও সেটিংস', 'Profile & Settings')}
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl overflow-hidden flex items-center justify-center transition-colors shrink-0 ${
              screen === 'settings'
                ? 'bg-white/25 ring-2 ring-[#DCF8C6] text-[#DCF8C6]'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={tr('প্রোফাইল ও সেটিংস', 'Profile & Settings')}
          >
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.name || tr('অ্যাডমিন', 'Admin')}
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-5 h-5" />
            )}
          </button>
        </div>
      </header>

      {schemaMissing && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-3 text-center text-sm font-medium">
          {tr(
            'আপনার Supabase প্রজেক্টে টেবিলগুলো এখনও তৈরি হয়নি — supabase_schema.sql ফাইলটি Supabase Dashboard → SQL Editor-এ পেস্ট করে একবার Run করুন।',
            'Tables are not yet created in your Supabase project — paste supabase_schema.sql into Supabase Dashboard → SQL Editor and run it once.'
          )}
        </div>
      )}

      {permissionError && !schemaMissing && (
        <div className="bg-red-50 border-b border-red-200 text-red-950 px-4 py-3.5 text-sm">
          <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="font-bold">
                {tr('Supabase টেবিলের অনুমতি (GRANT) চালু করা হয়নি', 'Supabase table permissions (GRANT) not enabled')}
              </p>
              <p className="text-xs text-red-800">
                {tr(
                  'Supabase Dashboard → SQL Editor → New Query-তে SQL কপি করে একবার Run করুন।',
                  'Copy the SQL and run it once in Supabase Dashboard → SQL Editor → New Query.'
                )}{' '}
                ({permissionError})
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(SUPABASE_GRANTS_FIX_SQL);
                    showToast(
                      tr('SQL কপি হয়েছে — Supabase SQL Editor-এ পেস্ট করে Run করুন।', 'SQL copied — paste and run in Supabase SQL Editor.'),
                      'success'
                    );
                  } catch {
                    showToast(
                      tr('কপি করা যায়নি, supabase_schema.sql থেকে কপি করুন।', 'Could not copy; please copy from supabase_schema.sql.'),
                      'error'
                    );
                  }
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-red-700 text-white font-semibold text-xs flex items-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                {tr('SQL কপি করুন', 'Copy SQL')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPermissionError('');
                  setReloadTick((v) => v + 1);
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-white border border-red-300 text-red-900 font-semibold text-xs flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                {tr('আবার চেক করুন', 'Check Again')}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex w-full">
        {/* Desktop Admin Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-slate-200 px-3 py-4 gap-1 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto">
          {(() => {
            const sidebarItems: Array<{ id: AdminScreen; label: string; icon: React.ComponentType<{ className?: string }> }> = [
              { id: 'home', label: tr('ড্যাশবোর্ড', 'Dashboard'), icon: Home },
              { id: 'orders', label: tr('নতুন অর্ডার', 'Orders'), icon: ClipboardList },
              { id: 'pricing', label: tr('আজকের দাম ও স্টক', 'Prices & Stock'), icon: Banknote },
              { id: 'products', label: tr('পণ্য তালিকা', 'Products'), icon: PackagePlus },
              { id: 'combos', label: tr('কম্বো প্যাকেজ', 'Combos'), icon: Package },
              { id: 'coupons', label: tr('কুপন ও প্রোমো', 'Coupons'), icon: TicketPercent },
              { id: 'quick_orders', label: tr('কুইক লিস্ট অর্ডার', 'Quick Lists'), icon: FileImage },
              { id: 'auto_baskets', label: tr('অটো বাজার', 'Auto-Baskets'), icon: CalendarSync },
              { id: 'purchase_list', label: tr('পাইকারি লিস্ট', 'Purchase List'), icon: ShoppingBag },
              { id: 'profit', label: tr('লাভের রিপোর্ট', 'Profit Report'), icon: TrendingUp },
              { id: 'cash', label: tr('রাইডার ক্যাশ হিসাব', 'Rider Cash'), icon: Wallet },
              { id: 'reports', label: tr('হিসাব ও রিপোর্ট', 'Reports'), icon: BarChart3 },
              { id: 'feedback', label: tr('রিভিউ ও অভিযোগ', 'Feedback'), icon: MessageSquareText },
              { id: 'promo', label: tr('বিজ্ঞাপন ও অফার', 'Ads & Offers'), icon: Megaphone },
              { id: 'areas', label: tr('এলাকা ডিসকাউন্ট', 'Areas'), icon: MapPin },
              { id: 'referrals', label: tr('রেফার ও আয়', 'Referrals'), icon: Gift },
              { id: 'policies', label: tr('নীতিমালা', 'Policies'), icon: FileText },
              { id: 'settings', label: tr('সেটিংস', 'Settings'), icon: Settings },
            ];
            const orderIdx = (id: AdminScreen) => {
              if (id === 'home') return -1;
              if (id === 'settings') return 9999;
              const i = cardOrder.indexOf(id);
              return i === -1 ? 999 : i;
            };
            return [...sidebarItems].sort((a, b) => orderIdx(a.id) - orderIdx(b.id));
          })().map((item) => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'home') {
                    if (screen !== 'home') goBackFromScreen(screen);
                  } else if (item.id === 'orders') {
                    openOrdersWithFilter('pending');
                  } else {
                    openScreen(item.id, screen);
                  }
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-[#075E54] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-3 mt-2 border-t border-slate-200">
            <p className="px-3 pb-1.5 text-[11px] font-semibold text-slate-400">
              {tr('অডিট মডিউল', 'Audit Module')}
            </p>
            <button
              type="button"
              onClick={() => openScreen('accounts_audit', screen)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors text-left whitespace-nowrap ${
                screen === 'accounts_audit'
                  ? 'bg-[#075E54] text-white'
                  : 'bg-emerald-50/70 text-[#075E54] hover:bg-emerald-100/80 border border-emerald-200/70'
              }`}
            >
              <Calculator className="w-4 h-4 shrink-0" />
              <span className="truncate">{tr('হিসাব ও অডিট', 'Accounts & Audit')}</span>
            </button>
          </div>
        </aside>

        <main className={`flex-1 min-w-0 mx-auto px-4 sm:px-6 py-5 ${screen === 'accounts_audit' ? 'max-w-[1400px]' : 'max-w-6xl'}`}>
        {screen === 'home' && (
          <div className="space-y-6 animate-fade-in">
            {/* Greeting + Shop Open/Closed Switch */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[#111B21]">
                  {tr(
                    `আসসালামু আলাইকুম, ${profile?.name || 'দোকানদার'}`,
                    `Welcome, ${profile?.name || 'Admin'}`
                  )}
                </h1>
                <p className="text-sm text-[#54656F] mt-0.5">
                  {tr('আজকের দোকান ও অর্ডার পরিচালনা করুন', "Manage today's shop and orders")}
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleShopOpen}
                className={`min-h-[48px] px-5 rounded-2xl font-bold text-sm flex items-center gap-2 transition-colors ${
                  settings.isOpen
                    ? 'bg-[#075E54] text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                <Store className="w-5 h-5" />
                {settings.isOpen ? tr('দোকান খোলা', 'Shop Open') : tr('দোকান বন্ধ', 'Shop Closed')}
              </button>
            </div>

            {/* Today's Summary KPI Strip (clickable to inspect customers) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <button
                type="button"
                onClick={() => openOrdersWithFilter('today')}
                className="text-left bg-white hover:border-[#128C7E] rounded-3xl border border-slate-200 p-4 space-y-1 transition-colors"
              >
                <p className="text-xs text-[#54656F]">{tr('আজকের অর্ডার', "Today's Orders")}</p>
                <p className="text-2xl font-bold text-[#111B21] tabular-nums">
                  {num(todayStats.todayOrdersCount)}
                </p>
              </button>
              <button
                type="button"
                onClick={() => openOrdersWithFilter('delivered')}
                className="text-left bg-white hover:border-[#128C7E] rounded-3xl border border-slate-200 p-4 space-y-1 transition-colors"
              >
                <p className="text-xs text-[#54656F]">{tr('আজকের বিক্রি', "Today's Sales")}</p>
                <p className="text-xl sm:text-2xl font-bold text-[#075E54] tabular-nums leading-tight">
                  {taka(todayStats.totalSales)}
                </p>
              </button>
              <button
                type="button"
                onClick={() => openOrdersWithFilter('accepted')}
                className="text-left bg-white hover:border-amber-400 rounded-3xl border border-slate-200 p-4 space-y-1 transition-colors"
              >
                <p className="text-xs text-[#54656F]">{tr('ডেলিভারি বাকি', 'Pending Delivery')}</p>
                <p className="text-2xl font-bold text-amber-700 tabular-nums">
                  {num(todayStats.pendingDelivery)}
                </p>
              </button>
              <button
                type="button"
                onClick={() => openOrdersWithFilter('delivered')}
                className="text-left bg-emerald-50/80 hover:border-emerald-400 rounded-3xl border border-emerald-200 p-4 space-y-1 transition-colors"
              >
                <p className="text-xs font-semibold text-emerald-800 flex items-center gap-1">
                  <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                  {tr('ডেলিভারি হয়েছে', 'Delivered')}
                </p>
                <p className="text-2xl font-bold text-emerald-800 tabular-nums">
                  {num(todayStats.deliveredCount)}
                </p>
                <p className="text-[11px] text-emerald-700 tabular-nums">
                  {tr(`আজ: ${num(todayStats.deliveredTodayCount)}টি · দেখুন →`, `Today: ${num(todayStats.deliveredTodayCount)} · View →`)}
                </p>
              </button>
              <button
                type="button"
                onClick={() => openOrdersWithFilter('closed')}
                className="text-left col-span-2 sm:col-span-1 bg-red-50/80 hover:border-red-400 rounded-3xl border border-red-200 p-4 space-y-1 transition-colors"
              >
                <p className="text-xs font-semibold text-red-800 flex items-center gap-1">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  {tr('বাতিল হয়েছে', 'Cancelled')}
                </p>
                <p className="text-2xl font-bold text-red-800 tabular-nums">
                  {num(todayStats.cancelledCount)}
                </p>
                <p className="text-[11px] text-red-700 tabular-nums">
                  {tr(`আজ: ${num(todayStats.cancelledTodayCount)}টি · দেখুন →`, `Today: ${num(todayStats.cancelledTodayCount)} · View →`)}
                </p>
              </button>
            </div>

            {/* Big Admin Action Cards (Customizable Drag & Drop Order) */}
            {(() => {
              const persistCardOrder = (nextOrder: string[], toastMsg?: string) => {
                const normalized = normalizeAdminCardOrder(nextOrder);
                setCardOrder(normalized);
                try {
                  window.localStorage.setItem(ADMIN_CARD_ORDER_STORAGE_KEY, JSON.stringify(normalized));
                } catch {
                  // ignore
                }
                void supabase
                  .from('settings')
                  .upsert(buildAdminDashboardOrderPayload(normalized), { onConflict: 'id' });
                if (toastMsg) showToast(toastMsg, 'success');
              };

              const cardDefs: Record<string, AdminDashboardCardItem> = {
                orders: {
                  id: 'orders',
                  onClick: () => openOrdersWithFilter('pending'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                        <ClipboardList className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('নতুন অর্ডার', 'Orders')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('গ্রহণ, প্রত্যাখ্যান, ম্যাপ ও প্যাকিং তালিকা', 'Accept, reject, assign riders & packing list')}
                        </p>
                      </div>
                      {todayStats.newOrdersCount > 0 && (
                        <span className="min-w-[36px] h-[36px] px-2.5 rounded-full bg-red-600 text-white text-base font-bold flex items-center justify-center tabular-nums shadow-sm">
                          {num(todayStats.newOrdersCount)}
                        </span>
                      )}
                    </>
                  ),
                },
                pricing: {
                  id: 'pricing',
                  onClick: () => openScreen('pricing'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
                        <Banknote className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('আজকের দাম ও স্টক', 'Prices & Stock')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('এক স্ক্রিনে সব পণ্যের দাম ও আছে/নেই আপডেট', 'Update all prices & availability in one screen')}
                        </p>
                      </div>
                    </>
                  ),
                },
                products: {
                  id: 'products',
                  onClick: () => openScreen('products'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                        <PackagePlus className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('পণ্য যোগ / এডিট', 'Add / Edit Products')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('নতুন পণ্য, ছবি, বাজার, ডিসকাউন্ট ও একক', 'New items, photos, discounts & units')}
                        </p>
                      </div>
                    </>
                  ),
                },
                combos: {
                  id: 'combos',
                  onClick: () => openScreen('combos'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
                        <Package className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('কম্বো প্যাকেজ', 'Combo Packages')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('ফ্যামিলি, ব্যাচেলর, ডিসকাউন্ট ও রেডি টু কুক কম্বো', 'Family, Bachelor, Discount & Ready to Cook')}
                        </p>
                      </div>
                    </>
                  ),
                },
                promo: {
                  id: 'promo',
                  onClick: () => openScreen('promo'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                        <Megaphone className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                            {tr('বিজ্ঞাপন ও অফার', 'Ads & Offers')}
                          </h2>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                              promo.isActive
                                ? 'bg-[#E8F5E9] text-[#075E54]'
                                : 'bg-slate-100 text-[#54656F]'
                            }`}
                          >
                            {promo.isActive ? tr('চালু', 'Active') : tr('বন্ধ', 'Off')}
                          </span>
                        </div>
                        <p className="text-sm text-[#54656F] mt-1 line-clamp-1">
                          {promo.title || tr('হোম পেজে দৈনিক বিজ্ঞাপন দিন ও নোটিফিকেশন পাঠান', 'Publish daily banners & send offer alerts')}
                        </p>
                      </div>
                    </>
                  ),
                },
                intro: {
                  id: 'intro',
                  onClick: () => openScreen('intro'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                        <Clapperboard className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                            {tr('ইন্ট্রো ভিডিও / পোস্টার', 'Intro Video / Poster')}
                          </h2>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                              settings.customerIntro?.mode === 'off'
                                ? 'bg-slate-100 text-[#54656F]'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {settings.customerIntro?.mode === 'video'
                              ? tr('ভিডিও', 'Video')
                              : settings.customerIntro?.mode === 'image'
                              ? tr('পোস্টার', 'Poster')
                              : settings.customerIntro?.mode === 'off'
                              ? tr('বন্ধ', 'Off')
                              : tr('কার্টুন', 'Cartoon')}
                          </span>
                        </div>
                        <p className="text-sm text-[#54656F] mt-1 line-clamp-1">
                          {tr('অ্যাপ খোলার শুরুতে ভিডিও, ব্যানার বা পোস্টার (স্কিপ বাটনসহ)', 'Startup video, banner or poster with skip countdown')}
                        </p>
                      </div>
                    </>
                  ),
                },
                feedback: {
                  id: 'feedback',
                  onClick: () => {
                    setFeedbackSearchSeed('');
                    openScreen('feedback');
                  },
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                        <MessageSquareText className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('রিভিউ ও অভিযোগ', 'Reviews & Complaints')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('কে রিভিউ বা অভিযোগ দিয়েছে দেখুন ও উত্তর দিন', 'View customer identity, feedback & reply')}
                        </p>
                      </div>
                      {todayStats.openFeedbackCount > 0 && (
                        <span className="min-w-[36px] h-[36px] px-2.5 rounded-full bg-rose-600 text-white text-base font-bold flex items-center justify-center tabular-nums shadow-sm">
                          {num(todayStats.openFeedbackCount)}
                        </span>
                      )}
                    </>
                  ),
                },
                cash: {
                  id: 'cash',
                  onClick: () => openScreen('cash'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                        <Wallet className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('রাইডার ক্যাশ হিসাব', 'Rider Cash Handovers')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {todayStats.pendingCashCount > 0
                            ? tr(
                                `${num(todayStats.pendingCashCount)}টি জমা (${taka(todayStats.pendingCashAmount)}) এক্সেপ্ট করার অপেক্ষায়`,
                                `${num(todayStats.pendingCashCount)} handover (${taka(todayStats.pendingCashAmount)}) waiting to accept`
                              )
                            : tr('রাইডারের দেওয়া ক্যাশ দেখুন ও এক্সেপ্ট করুন', 'Review & accept cash handed over by riders')}
                        </p>
                      </div>
                      {todayStats.pendingCashCount > 0 && (
                        <span className="min-w-[36px] h-[36px] px-2.5 rounded-full bg-amber-500 text-white text-base font-bold flex items-center justify-center tabular-nums shadow-sm">
                          {num(todayStats.pendingCashCount)}
                        </span>
                      )}
                    </>
                  ),
                },
                reports: {
                  id: 'reports',
                  onClick: () => openScreen('reports'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
                        <BarChart3 className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('হিসাব ও রিপোর্ট', 'Reports & Accounts')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('আজকের, গতকালের ও সপ্তাহের বিক্রি এবং সেরা পণ্যের রিপোর্ট', 'Daily, weekly sales & best-selling items report')}
                        </p>
                      </div>
                    </>
                  ),
                },
                accounts_audit: {
                  id: 'accounts_audit',
                  onClick: () => openScreen('accounts_audit'),
                  className: 'bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200',
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-[#075E54] text-white flex items-center justify-center shrink-0">
                        <Calculator className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('হিসাব ও অডিট', 'Accounts & Audit')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('ক্রয় লট, পচন খরচ, প্রকৃত নিট লাভ, রিসিট অডিট ও CSV', 'Purchase lots, spoilage, net profit, receipt audit & CSV')}
                        </p>
                      </div>
                    </>
                  ),
                },
                areas: {
                  id: 'areas',
                  onClick: () => openScreen('areas'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                        <MapPin className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('এলাকা ও গ্রুপ ডিসকাউন্ট', 'Areas & Zone Discounts')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('এলাকাভিত্তিক কাস্টমার গ্রুপ ও টার্গেটেড ছাড় নিয়ন্ত্রণ', 'Manage zones & targeted area discounts')}
                        </p>
                      </div>
                    </>
                  ),
                },
                coupons: {
                  id: 'coupons',
                  onClick: () => openScreen('coupons'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#075E54] flex items-center justify-center shrink-0">
                        <TicketPercent className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('কুপন ও প্রোমো কোড', 'Coupons & Promo Codes')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('NEW50 বা % ছাড়ের কুপন তৈরি ও নিয়ন্ত্রণ করুন', 'Create & manage discount coupon codes')}
                        </p>
                      </div>
                    </>
                  ),
                },
                purchase_list: {
                  id: 'purchase_list',
                  onClick: () => openScreen('purchase_list'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('পাইকারি বাজারের লিস্ট', 'Wholesale Purchase List')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('সকল পেন্ডিং অর্ডারের মোট পণ্য তালিকা ও আনুমানিক খরচ', 'Aggregated buying list from active orders')}
                        </p>
                      </div>
                    </>
                  ),
                },
                profit: {
                  id: 'profit',
                  onClick: () => openScreen('profit'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                        <TrendingUp className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('ক্রয়মূল্য ও লাভের রিপোর্ট', 'Profit Margin Report')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('বিক্রি, ক্রয়মূল্য, ডেলিভারিসহ নিট লাভ ও হার দেখুন', 'Revenue, cost, gross & net profit breakdown')}
                        </p>
                      </div>
                    </>
                  ),
                },
                quick_orders: {
                  id: 'quick_orders',
                  onClick: () => openScreen('quick_orders'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                        <FileImage className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('কুইক লিস্ট অর্ডার', 'Quick List Orders')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('কাস্টমারদের পাঠানো লিস্টের ছবি ও ভয়েস/টেক্সট অর্ডার', 'Handwritten photo, voice & text list orders')}
                        </p>
                      </div>
                    </>
                  ),
                },
                auto_baskets: {
                  id: 'auto_baskets',
                  onClick: () => openScreen('auto_baskets'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                        <CalendarSync className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('অটো বাজার সাবস্ক্রিপশন', 'Auto-Basket Subscriptions')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('কাস্টমারদের দৈনিক, সাপ্তাহিক ও মাসিক বাজারের তালিকা', 'Customer recurring daily/weekly/monthly baskets')}
                        </p>
                      </div>
                    </>
                  ),
                },
                policies: {
                  id: 'policies',
                  onClick: () => openScreen('policies'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                        <FileText className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                          {tr('শর্তাবলী ও নীতিমালা', 'Terms & Policies')}
                        </h2>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr('টার্মস, প্রাইভেসি, রিফান্ড ও ডেলিভারি পলিসি আপডেট', 'Edit terms, privacy, refund & delivery policies')}
                        </p>
                      </div>
                    </>
                  ),
                },
                referrals: {
                  id: 'referrals',
                  onClick: () => openScreen('referrals'),
                  content: (
                    <>
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#075E54] flex items-center justify-center shrink-0">
                        <Gift className="w-8 h-8" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl sm:text-2xl font-bold text-[#111B21]">
                            {tr('রেফার ও আয়', 'Refer & Earn')}
                          </h2>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                              referralSettings.isEnabled && referralSettings.isVisibleToCustomers
                                ? 'bg-[#E8F5E9] text-[#075E54]'
                                : 'bg-slate-100 text-[#54656F]'
                            }`}
                          >
                            {referralSettings.isEnabled
                              ? referralSettings.isVisibleToCustomers
                                ? tr('চালু', 'Active')
                                : tr('ইনভিজিবল', 'Hidden')
                              : tr('বন্ধ', 'Off')}
                          </span>
                        </div>
                        <p className="text-sm text-[#54656F] mt-1">
                          {tr(
                            'পয়েন্ট সেটিংস, ন্যূনতম অর্ডার, লগ ও ভিজিবিলিটি নিয়ন্ত্রণ',
                            'Rewards, min order, referral logs & visibility'
                          )}
                        </p>
                      </div>
                      {todayStats.pendingReferralsCount > 0 && (
                        <span className="min-w-[36px] h-[36px] px-2.5 rounded-full bg-amber-500 text-white text-base font-bold flex items-center justify-center tabular-nums shadow-sm">
                          {num(todayStats.pendingReferralsCount)}
                        </span>
                      )}
                    </>
                  ),
                },
              };

              const orderedCards = cardOrder
                .map((id) => cardDefs[id])
                .filter((c): c is AdminDashboardCardItem => Boolean(c));
              const hasCustomOrder =
                cardOrder.join(',') !== DEFAULT_ADMIN_CARD_ORDER.join(',');

              return (
                <AdminSortableCardsGrid
                  cards={orderedCards}
                  hasCustomOrder={hasCustomOrder}
                  onOrderChange={(nextOrder) =>
                    persistCardOrder(
                      nextOrder,
                      tr('অপশনের ক্রম সেভ হয়েছে!', 'Dashboard order saved!')
                    )
                  }
                  onResetOrder={() =>
                    persistCardOrder(
                      DEFAULT_ADMIN_CARD_ORDER,
                      tr('ডিফল্ট অর্ডারে ফিরে গেছে।', 'Reset to default order.')
                    )
                  }
                />
              );
            })()}
          </div>
        )}

        {screen === 'orders' && (
          <AdminOrdersView
            orders={orders}
            products={products}
            settings={settings}
            feedbackList={feedbackList}
            customerEmailMap={customerEmailMap}
            initialFilter={orderInitialFilter}
            onOpenFeedback={(searchSeed) => {
              setFeedbackSearchSeed(searchSeed || '');
              openScreen('feedback', 'orders');
            }}
            onBack={() => goBackFromScreen('orders')}
            onToast={showToast}
          />
        )}

        {screen === 'cash' && (
          <AdminCashHandoversView
            handovers={cashHandovers}
            orders={orders}
            schemaError={cashSchemaError}
            onRetry={() => setReloadTick((v) => v + 1)}
            onBack={() => goBackFromScreen('cash')}
            onToast={showToast}
          />
        )}

        {screen === 'pricing' && (
          <AdminPricingView
            products={products}
            settings={settings}
            onBack={() => goBackFromScreen('pricing')}
            onToast={showToast}
          />
        )}

        {screen === 'products' && (
          <AdminProductsView
            products={products}
            settings={settings}
            onSettingsChange={setSettings}
            onProductDeleted={(productId) =>
              setProducts((prev) => prev.filter((p) => p.id !== productId))
            }
            onBack={() => goBackFromScreen('products')}
            onToast={showToast}
          />
        )}

        {screen === 'combos' && (
          <AdminCombosView
            combos={combos}
            products={products}
            settings={settings}
            onSaved={(next) => setCombos(next)}
            onBack={() => goBackFromScreen('combos')}
            onToast={showToast}
          />
        )}

        {screen === 'promo' && (
          <AdminPromoView
            promo={promo}
            onBack={() => goBackFromScreen('promo')}
            onSaved={(next) => setPromo(next)}
            onToast={showToast}
          />
        )}

        {screen === 'intro' && (
          <AdminIntroView
            intro={
              settings.customerIntro ?? {
                mode: 'cartoon',
                mediaUrl: '',
                fitMode: 'contain',
                title: '',
                subtitle: '',
                skipAfterSeconds: 2,
                autoCloseSeconds: 6,
                muted: true,
                appIconUrl: '',
              }
            }
            shopName={shopNameText(settings.shopName)}
            onSaved={(next) =>
              setSettings((prev) => ({ ...prev, customerIntro: next }))
            }
            onBack={() => goBackFromScreen('intro')}
            onToast={showToast}
          />
        )}

        {screen === 'areas' && (
          <AdminAreasView
            settings={settings}
            onSettingsChange={setSettings}
            onBack={() => goBackFromScreen('areas')}
            onToast={showToast}
          />
        )}

        {screen === 'policies' && (
          <AdminPoliciesView
            settings={settings}
            onSettingsChange={setSettings}
            onBack={() => goBackFromScreen('policies')}
            onToast={showToast}
          />
        )}

        {screen === 'coupons' && (
          <AdminCouponsView
            settings={settings}
            onSettingsChange={setSettings}
            onBack={() => goBackFromScreen('coupons')}
            onToast={showToast}
          />
        )}

        {screen === 'profit' && (
          <AdminProfitReportView
            orders={orders}
            products={products}
            settings={settings}
            onGoToProducts={() => openScreen('products')}
            onBack={() => goBackFromScreen('profit')}
          />
        )}

        {screen === 'purchase_list' && (
          <AdminPurchaseListView
            orders={orders}
            products={products}
            settings={settings}
            onBack={() => goBackFromScreen('purchase_list')}
            onToast={showToast}
          />
        )}

        {screen === 'quick_orders' && (
          <AdminQuickOrdersView
            orders={orders}
            onOpenOrders={() => openOrdersWithFilter('quick_list')}
            onBack={() => goBackFromScreen('quick_orders')}
            onToast={showToast}
          />
        )}

        {screen === 'auto_baskets' && (
          <AdminAutoBasketsView
            onBack={() => goBackFromScreen('auto_baskets')}
            onToast={showToast}
          />
        )}

        {screen === 'referrals' && (
          <AdminReferralsView
            referralSettings={referralSettings}
            referrals={referrals}
            schemaError={referralSchemaError}
            onRetry={() => setReloadTick((v) => v + 1)}
            onSettingsSaved={(next) => setReferralSettings(next)}
            onBack={() => goBackFromScreen('referrals')}
            onToast={showToast}
          />
        )}

        {screen === 'feedback' && (
          <AdminFeedbackView
            feedbackList={feedbackList}
            orders={orders}
            schemaError={feedbackSchemaError}
            initialSearch={feedbackSearchSeed}
            publicReviewsEnabled={settings.publicReviewsEnabled !== false}
            onPublicReviewsToggle={(enabled) =>
              setSettings((prev) => ({ ...prev, publicReviewsEnabled: enabled }))
            }
            onFeedbackChange={setFeedbackList}
            onRetry={() => setReloadTick((v) => v + 1)}
            onOpenOrders={() => openScreen('orders', 'feedback')}
            onBack={() => goBackFromScreen('feedback')}
            onToast={showToast}
          />
        )}

        {screen === 'reports' && (
          <AdminSettingsReportsView
            mode="reports"
            settings={settings}
            orders={orders}
            onBack={() => goBackFromScreen('reports')}
            onToast={showToast}
          />
        )}

        {screen === 'settings' && (
          <AdminSettingsReportsView
            mode="settings"
            settings={settings}
            orders={orders}
            alarmSettings={alarmSettings}
            alarmSchemaError={alarmSchemaError}
            onRetryAlarmSchema={() => void reloadAlarmSettings()}
            onSaveAlarmSettings={saveAlarmSettings}
            onSettingsChange={setSettings}
            onBack={() => goBackFromScreen('settings')}
            onRequestLogout={() => setShowLogoutConfirm(true)}
            onToast={showToast}
          />
        )}
        {screen === 'accounts_audit' && (
          <AccountsAuditPage
            onBack={() => goBackFromScreen('accounts_audit')}
            shopName={shopNameText(settings.shopName)}
            shopPhone={settings.phone}
            onToast={showToast}
          />
        )}
        </main>
      </div>

      {showLogoutConfirm && (
        <LogoutConfirmModal
          roleLabel={tr('অ্যাডমিন প্যানেল', 'Admin Panel')}
          onConfirm={logout}
          onClose={() => setShowLogoutConfirm(false)}
        />
      )}

      {showShareModal && (
        <AdminShareQRModal
          settings={settings}
          onClose={() => setShowShareModal(false)}
          onToast={showToast}
        />
      )}

      {alarmQueue.length > 0 && (
        <ActiveOrderAlarmOverlay
          mode="shop"
          order={alarmQueue[0]}
          extraCount={alarmQueue.length - 1}
          toneId={alarmSettings.shopAlarmToneId}
          busy={confirmingAlarmOrder}
          onPrimaryAction={(ord) => void handleConfirmAlarmOrder(ord)}
          onMute={handleMuteShopAlarm}
        />
      )}
    </div>
  );
};
