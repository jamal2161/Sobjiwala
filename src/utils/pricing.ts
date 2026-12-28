import type {
  AreaZone,
  AreasConfig,
  ComboPackage,
  DeliveryMode,
  Product,
  ProductDiscountConfig,
  SavedAddress,
  ShopSettings,
} from '../types';

export interface EffectiveDiscount {
  hasDiscount: boolean;
  originalPrice: number;
  finalPrice: number;
  discountAmount: number;
  discountPercent: number;
  labelBn: string;
  labelEn: string;
  config: ProductDiscountConfig | null;
}

export type DiscountSchedulePhase = 'none' | 'scheduled' | 'active' | 'ended';

export interface DiscountScheduleState {
  phase: DiscountSchedulePhase;
  hasSchedule: boolean;
  remainingMs: number;
  formattedClock: string;
  startMs: number | null;
  endMs: number | null;
}

export function formatCountdownClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function getDiscountScheduleState(
  settings: Pick<ShopSettings, 'discountEnabled' | 'discountStartAt' | 'discountEndAt'> | null | undefined,
  nowMs: number = Date.now()
): DiscountScheduleState {
  if (!settings || !settings.discountEnabled) {
    return { phase: 'none', hasSchedule: false, remainingMs: 0, formattedClock: '00:00:00', startMs: null, endMs: null };
  }
  const startRaw = settings.discountStartAt ? Date.parse(settings.discountStartAt) : NaN;
  const endRaw = settings.discountEndAt ? Date.parse(settings.discountEndAt) : NaN;
  const startMs = Number.isFinite(startRaw) ? startRaw : null;
  const endMs = Number.isFinite(endRaw) ? endRaw : null;

  if (startMs === null && endMs === null) {
    return { phase: 'none', hasSchedule: false, remainingMs: 0, formattedClock: '00:00:00', startMs: null, endMs: null };
  }
  if (startMs !== null && nowMs < startMs) {
    const rem = startMs - nowMs;
    return {
      phase: 'scheduled',
      hasSchedule: true,
      remainingMs: rem,
      formattedClock: formatCountdownClock(rem),
      startMs,
      endMs,
    };
  }
  if (endMs !== null && nowMs >= endMs) {
    return {
      phase: 'ended',
      hasSchedule: true,
      remainingMs: 0,
      formattedClock: '00:00:00',
      startMs,
      endMs,
    };
  }
  if (endMs !== null) {
    const rem = endMs - nowMs;
    return {
      phase: 'active',
      hasSchedule: true,
      remainingMs: rem,
      formattedClock: formatCountdownClock(rem),
      startMs,
      endMs,
    };
  }
  // Started with no end timer
  return {
    phase: 'active',
    hasSchedule: true,
    remainingMs: 0,
    formattedClock: '00:00:00',
    startMs,
    endMs: null,
  };
}

export function isAreaDiscountAllowed(
  areasConfig: AreasConfig | null | undefined,
  userId?: string | null
): boolean {
  if (!areasConfig || !Array.isArray(areasConfig.areas) || areasConfig.areas.length === 0) {
    return true;
  }
  if (!userId) {
    return Boolean(areasConfig.allowUnassignedDiscount);
  }
  const areaId = areasConfig.userAreaMap?.[userId];
  if (!areaId) {
    return Boolean(areasConfig.allowUnassignedDiscount);
  }
  const found = areasConfig.areas.find((a) => a.id === areaId);
  if (!found) {
    return Boolean(areasConfig.allowUnassignedDiscount);
  }
  return Boolean(found.discountEnabled);
}

export function isGlobalDiscountCurrentlyAllowed(
  settings:
    | Pick<
        ShopSettings,
        'discountEnabled' | 'discountStartAt' | 'discountEndAt' | 'areasConfig'
      >
    | null
    | undefined,
  opts?: { userId?: string | null; nowMs?: number; ignoreArea?: boolean }
): boolean {
  if (!settings || !settings.discountEnabled) return false;
  const sched = getDiscountScheduleState(settings, opts?.nowMs);
  if (sched.phase === 'scheduled' || sched.phase === 'ended') {
    return false;
  }
  if (!opts?.ignoreArea && !isAreaDiscountAllowed(settings.areasConfig, opts?.userId)) {
    return false;
  }
  return true;
}

export function getProductDiscount(
  product: Pick<Product, 'id' | 'price'>,
  settings:
    | (Pick<ShopSettings, 'discountEnabled' | 'productDiscounts'> &
        Partial<Pick<ShopSettings, 'discountStartAt' | 'discountEndAt' | 'areasConfig'>>)
    | null
    | undefined,
  opts?: { userId?: string | null; nowMs?: number; ignoreArea?: boolean; ignoreSchedule?: boolean }
): EffectiveDiscount {
  const originalPrice = Math.max(0, Number(product.price) || 0);
  const cfg = settings?.productDiscounts?.[product.id] ?? null;
  let globalOn = Boolean(settings?.discountEnabled ?? true);

  if (globalOn && settings && !opts?.ignoreSchedule) {
    const sched = getDiscountScheduleState(
      {
        discountEnabled: settings.discountEnabled,
        discountStartAt: settings.discountStartAt ?? null,
        discountEndAt: settings.discountEndAt ?? null,
      },
      opts?.nowMs
    );
    if (sched.phase === 'scheduled' || sched.phase === 'ended') {
      globalOn = false;
    }
  }
  if (globalOn && settings && !opts?.ignoreArea) {
    if (!isAreaDiscountAllowed(settings.areasConfig, opts?.userId)) {
      globalOn = false;
    }
  }

  if (!globalOn || !cfg || !cfg.enabled || originalPrice <= 0) {
    return {
      hasDiscount: false,
      originalPrice,
      finalPrice: originalPrice,
      discountAmount: 0,
      discountPercent: 0,
      labelBn: '',
      labelEn: '',
      config: cfg,
    };
  }

  const rawValue = Math.max(0, Number(cfg.value) || 0);
  let discountAmount = 0;

  if (cfg.type === 'percent') {
    const pct = Math.min(95, rawValue);
    discountAmount = Math.round((originalPrice * pct) / 100);
  } else {
    discountAmount = Math.min(Math.max(0, originalPrice - 1), Math.round(rawValue));
  }

  if (discountAmount <= 0) {
    return {
      hasDiscount: false,
      originalPrice,
      finalPrice: originalPrice,
      discountAmount: 0,
      discountPercent: 0,
      labelBn: '',
      labelEn: '',
      config: cfg,
    };
  }

  const finalPrice = Math.max(1, originalPrice - discountAmount);
  const actualAmount = originalPrice - finalPrice;
  const discountPercent = Math.round((actualAmount / originalPrice) * 100);

  const labelBn =
    cfg.type === 'percent'
      ? `${toBanglaDigits(Math.round(Math.min(95, rawValue)))}% ছাড়`
      : `৳${toBanglaDigits(actualAmount)} ছাড়`;
  const labelEn =
    cfg.type === 'percent'
      ? `${Math.round(Math.min(95, rawValue))}% OFF`
      : `৳${actualAmount} OFF`;

  return {
    hasDiscount: true,
    originalPrice,
    finalPrice,
    discountAmount: actualAmount,
    discountPercent,
    labelBn,
    labelEn,
    config: cfg,
  };
}

export function getEffectiveProductPrice(
  product: Pick<Product, 'id' | 'price'>,
  settings:
    | (Pick<ShopSettings, 'discountEnabled' | 'productDiscounts'> &
        Partial<Pick<ShopSettings, 'discountStartAt' | 'discountEndAt' | 'areasConfig'>>)
    | null
    | undefined,
  opts?: { userId?: string | null; nowMs?: number }
): number {
  return getProductDiscount(product, settings, opts).finalPrice;
}

export function getComboPricing(
  combo: ComboPackage,
  productMap: Map<string, Product>,
  settings: Pick<ShopSettings, 'discountEnabled' | 'productDiscounts'> &
    Partial<Pick<ShopSettings, 'discountStartAt' | 'discountEndAt' | 'areasConfig'>>,
  opts?: { userId?: string | null; nowMs?: number; ignoreArea?: boolean; ignoreSchedule?: boolean }
) {
  let regularTotal = 0;
  let effectiveItemsTotal = 0;
  let validCount = 0;
  const resolvedItems: Array<{
    product: Product;
    qty: number;
    unitPrice: number;
    effectiveUnitPrice: number;
    lineRegular: number;
    lineEffective: number;
  }> = [];

  for (const item of combo.items) {
    const p = productMap.get(item.productId);
    if (!p || p.isHidden) continue;
    const qtyVal = Math.max(0.25, Number(item.qty) || 1);
    const disc = getProductDiscount(p, settings, opts);
    const lineRegular = Math.round(p.price * qtyVal);
    const lineEffective = Math.round(disc.finalPrice * qtyVal);
    regularTotal += lineRegular;
    effectiveItemsTotal += lineEffective;
    validCount++;
    resolvedItems.push({
      product: p,
      qty: qtyVal,
      unitPrice: p.price,
      effectiveUnitPrice: disc.finalPrice,
      lineRegular,
      lineEffective,
    });
  }

  const discountAllowed =
    Boolean(settings.discountEnabled) &&
    (opts?.ignoreSchedule ||
      !['scheduled', 'ended'].includes(
        getDiscountScheduleState(
          {
            discountEnabled: settings.discountEnabled,
            discountStartAt: settings.discountStartAt ?? null,
            discountEndAt: settings.discountEndAt ?? null,
          },
          opts?.nowMs
        ).phase
      )) &&
    (opts?.ignoreArea || isAreaDiscountAllowed(settings.areasConfig, opts?.userId));

  const discountMode: 'offer_price' = 'offer_price';
  const configuredAmount =
    combo.overridePrice !== null && Number.isFinite(Number(combo.overridePrice))
      ? Math.max(0, Math.round(Number(combo.overridePrice)))
      : 0;

  const hasExplicitComboDiscount =
    Boolean(combo.discountEnabled) &&
    configuredAmount > 0 &&
    validCount > 0;

  const comboPrice = hasExplicitComboDiscount
    ? configuredAmount
    : effectiveItemsTotal;

  const savingsAmount = Math.max(0, regularTotal - comboPrice);
  const discountAmount = savingsAmount;
  const savings = savingsAmount;
  const finalTotal = comboPrice;

  const showStrikethrough =
    savingsAmount > 0 &&
    regularTotal > comboPrice &&
    (hasExplicitComboDiscount || discountAllowed);

  const hasDiscount = hasExplicitComboDiscount || (savingsAmount > 0 && discountAllowed);

  return {
    resolvedItems,
    validCount,
    regularTotal,
    effectiveItemsTotal,
    comboPrice,
    savingsAmount,
    discountAmount,
    finalTotal,
    savings,
    discountMode,
    configuredAmount,
    hasExplicitComboDiscount,
    showStrikethrough,
    hasDiscount,
  };
}

export interface MatchedCartCombo {
  combo: ComboPackage;
  count: number;
  regularTotal: number;
  effectiveItemsTotal: number;
  comboPrice: number;
  savingsAmount: number;
  discountAmount: number;
  finalTotal: number;
  savings: number;
  discountMode: 'offer_price';
  extraAdjustment: number; // positive means subtract from itemsSubtotal; negative means add
}

export function calculateCartComboSummary(
  cart: Array<{ productId: string; qty: number; price: number }>,
  combos: ComboPackage[],
  productMap: Map<string, Product>,
  settings: Pick<ShopSettings, 'discountEnabled' | 'productDiscounts'> &
    Partial<Pick<ShopSettings, 'discountStartAt' | 'discountEndAt' | 'areasConfig'>>,
  opts?: { userId?: string | null; nowMs?: number; ignoreArea?: boolean; ignoreSchedule?: boolean }
) {
  let regularSubtotal = 0;
  let itemsSubtotal = 0;
  const remainingQty = new Map<string, number>();

  for (const item of cart) {
    const live = productMap.get(item.productId);
    const qtyVal = Math.max(0, Number(item.qty) || 0);
    if (qtyVal <= 0) continue;
    if (live) {
      const disc = getProductDiscount(live, settings, opts);
      regularSubtotal += live.price * qtyVal;
      itemsSubtotal += disc.finalPrice * qtyVal;
    } else {
      regularSubtotal += item.price * qtyVal;
      itemsSubtotal += item.price * qtyVal;
    }
    remainingQty.set(item.productId, Number(((remainingQty.get(item.productId) || 0) + qtyVal).toFixed(4)));
  }

  const roundedRegularSubtotal = Math.round(regularSubtotal);
  const roundedItemsSubtotal = Math.round(itemsSubtotal);
  const productDiscountTotal = Math.max(0, roundedRegularSubtotal - roundedItemsSubtotal);

  // Match active combos that have explicit combo discounts (prioritize discount slug first)
  const sortedCombos = [...combos]
    .filter((c) => c.isVisible && c.discountEnabled && c.overridePrice && c.overridePrice > 0 && c.items.length > 0)
    .sort((a, b) => {
      if (a.slug === 'discount' && b.slug !== 'discount') return -1;
      if (b.slug === 'discount' && a.slug !== 'discount') return 1;
      return 0;
    });

  const matchedCombos: MatchedCartCombo[] = [];
  let comboAdjustment = 0;
  let comboCoveredProductDiscount = 0;

  for (const combo of sortedCombos) {
    const pricing = getComboPricing(combo, productMap, settings, opts);
    if (!pricing.hasExplicitComboDiscount || pricing.resolvedItems.length === 0) continue;

    // Determine how many complete sets of this combo are in remainingQty
    let maxSets = Infinity;
    for (const it of pricing.resolvedItems) {
      const avail = remainingQty.get(it.product.id) || 0;
      const sets = Math.floor((avail + 1e-6) / it.qty);
      if (sets < maxSets) maxSets = sets;
    }
    if (!Number.isFinite(maxSets) || maxSets <= 0) continue;

    // Deduct consumed quantities
    for (const it of pricing.resolvedItems) {
      const avail = remainingQty.get(it.product.id) || 0;
      remainingQty.set(it.product.id, Math.max(0, Number((avail - it.qty * maxSets).toFixed(4))));
    }

    const extraPerSet = pricing.effectiveItemsTotal - pricing.comboPrice;
    const totalExtra = extraPerSet * maxSets;
    comboAdjustment += totalExtra;
    comboCoveredProductDiscount += Math.max(0, (pricing.regularTotal - pricing.effectiveItemsTotal) * maxSets);

    const setRegularTotal = pricing.regularTotal * maxSets;
    const setComboPrice = pricing.comboPrice * maxSets;
    const setSavingsAmount = Math.max(0, setRegularTotal - setComboPrice);

    matchedCombos.push({
      combo,
      count: maxSets,
      regularTotal: setRegularTotal,
      effectiveItemsTotal: pricing.effectiveItemsTotal * maxSets,
      comboPrice: setComboPrice,
      savingsAmount: setSavingsAmount,
      discountAmount: setSavingsAmount,
      finalTotal: setComboPrice,
      savings: setSavingsAmount,
      discountMode: 'offer_price',
      extraAdjustment: totalExtra,
    });
  }

  const standaloneProductDiscountTotal = Math.max(0, productDiscountTotal - comboCoveredProductDiscount);
  const finalSubtotal = Math.max(0, Math.round(roundedItemsSubtotal - comboAdjustment));
  const totalSavings = Math.max(0, roundedRegularSubtotal - finalSubtotal);
  const hasAnyDiscount =
    matchedCombos.length > 0 || productDiscountTotal > 0;
  const showStrikethrough =
    roundedRegularSubtotal > 0 &&
    (totalSavings > 0 ||
      matchedCombos.some((m) => m.regularTotal !== m.comboPrice));

  return {
    regularSubtotal: roundedRegularSubtotal,
    itemsSubtotal: roundedItemsSubtotal,
    productDiscountTotal: standaloneProductDiscountTotal,
    comboAdjustment,
    finalSubtotal,
    totalSavings,
    matchedCombos,
    hasAnyDiscount,
    showStrikethrough,
  };
}

export const DEFAULT_DELIVERY_DISCOUNT_MIN_ORDER = 200;
export const DEFAULT_DELIVERY_DISCOUNT_AMOUNT = 20;

export interface DeliveryModeChargeBreakdown {
  baseCharge: number;
  discountMinOrder: number;
  discountAmount: number;
  appliedDiscount: number;
  finalCharge: number;
  isFreeByMinOrder: boolean;
  hasThresholdDiscount: boolean;
}

export function calculateDeliveryModeCharge(
  mode: DeliveryMode,
  subtotal: number,
  freeDeliveryMinOrder: number
): DeliveryModeChargeBreakdown {
  const baseCharge = Math.max(0, Number(mode.charge) || 0);
  const minOrder =
    mode.discountMinOrder !== undefined && Number.isFinite(Number(mode.discountMinOrder))
      ? Math.max(0, Number(mode.discountMinOrder))
      : DEFAULT_DELIVERY_DISCOUNT_MIN_ORDER;
  const rawDiscount =
    mode.discountAmount !== undefined && Number.isFinite(Number(mode.discountAmount))
      ? Math.max(0, Number(mode.discountAmount))
      : DEFAULT_DELIVERY_DISCOUNT_AMOUNT;

  if (mode.freeAboveMinOrder && subtotal >= freeDeliveryMinOrder) {
    return {
      baseCharge,
      discountMinOrder: minOrder,
      discountAmount: rawDiscount,
      appliedDiscount: baseCharge,
      finalCharge: 0,
      isFreeByMinOrder: true,
      hasThresholdDiscount: false,
    };
  }

  if (rawDiscount > 0 && subtotal >= minOrder && baseCharge > 0) {
    const appliedDiscount = Math.min(baseCharge, rawDiscount);
    return {
      baseCharge,
      discountMinOrder: minOrder,
      discountAmount: rawDiscount,
      appliedDiscount,
      finalCharge: Math.max(0, baseCharge - appliedDiscount),
      isFreeByMinOrder: false,
      hasThresholdDiscount: true,
    };
  }

  return {
    baseCharge,
    discountMinOrder: minOrder,
    discountAmount: rawDiscount,
    appliedDiscount: 0,
    finalCharge: baseCharge,
    isFreeByMinOrder: false,
    hasThresholdDiscount: false,
  };
}

export const MAX_SAVED_ADDRESSES = 3;

export function normalizeAddressText(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function findDuplicateAddress(
  addresses: SavedAddress[],
  rawText: string,
  excludeId?: string
): SavedAddress | null {
  const norm = normalizeAddressText(rawText);
  if (!norm) return null;
  return (
    addresses.find(
      (a) => a.id !== excludeId && normalizeAddressText(a.addressText) === norm
    ) ?? null
  );
}

export function matchAreaByAddress(
  addressText: string,
  areas: AreaZone[]
): AreaZone | null {
  const norm = normalizeAddressText(addressText);
  if (!norm || areas.length === 0) return null;
  return (
    areas.find((area) => {
      const areaNorm = normalizeAddressText(area.name);
      return areaNorm.length >= 2 && norm.includes(areaNorm);
    }) ?? null
  );
}

function toBanglaDigits(n: number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

const CUSTOMER_NOTIF_KEY = 'sobjiwala_customer_notif_enabled';

export function isCustomerNotifEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(CUSTOMER_NOTIF_KEY);
    if (raw === null) return true; // ON by default
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

export function setCustomerNotifEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(CUSTOMER_NOTIF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export async function showCustomerPushNotification(
  title: string,
  body: string,
  tag = 'sobjiwala-order'
): Promise<void> {
  if (!isCustomerNotifEnabled()) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag,
        });
        return;
      }
    }
  } catch {
    // Fallback below
  }

  try {
    new Notification(title, { body, icon: '/icon-192.png', tag });
  } catch {
    // ignore environments where direct Notification constructor is blocked
  }
}
