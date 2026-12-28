import {
  getProductMarket,
  type CouponCode,
  type MarketKey,
  type Order,
  type Product,
  type VegUnit,
} from '../types';
import { isSameDay, parseDateValue, roundMoney } from './bengali';

export interface CouponValidationResult {
  valid: boolean;
  coupon: CouponCode | null;
  discountAmount: number;
  errorBn: string;
  errorEn: string;
}

export function validateAndCalculateCoupon(
  rawCode: string,
  coupons: CouponCode[] | undefined,
  subtotal: number
): CouponValidationResult {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      errorBn: 'কুপন কোড লিখুন।',
      errorEn: 'Enter a coupon code.',
    };
  }

  const list = Array.isArray(coupons) ? coupons : [];
  const found = list.find((c) => c.code.trim().toUpperCase() === code);
  if (!found) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      errorBn: 'কুপন কোডটি সঠিক নয়।',
      errorEn: 'Invalid coupon code.',
    };
  }

  if (!found.isActive) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      errorBn: 'এই কুপন কোডটি বর্তমানে বন্ধ আছে।',
      errorEn: 'This coupon is currently inactive.',
    };
  }

  if (found.expiresAt) {
    const expMs = Date.parse(found.expiresAt);
    if (Number.isFinite(expMs) && Date.now() > expMs + 86400000 - 1000) {
      return {
        valid: false,
        coupon: null,
        discountAmount: 0,
        errorBn: 'এই কুপন কোডের মেয়াদ শেষ হয়ে গেছে।',
        errorEn: 'This coupon has expired.',
      };
    }
  }

  if (found.minOrder > 0 && subtotal < found.minOrder) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      errorBn: `এই কুপন ব্যবহারের জন্য কমপক্ষে ৳${Math.round(found.minOrder)} টাকার বাজার করতে হবে।`,
      errorEn: `Minimum order of ৳${Math.round(found.minOrder)} required for this coupon.`,
    };
  }

  let discountAmount = 0;
  if (found.type === 'percent') {
    const pct = Math.min(95, Math.max(0, Number(found.value) || 0));
    discountAmount = Math.round((subtotal * pct) / 100);
    if (found.maxDiscount > 0) {
      discountAmount = Math.min(discountAmount, Math.round(found.maxDiscount));
    }
  } else {
    discountAmount = Math.round(Math.max(0, Number(found.value) || 0));
  }

  discountAmount = Math.min(Math.max(0, Math.round(subtotal)), discountAmount);
  if (discountAmount <= 0) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      errorBn: 'এই অর্ডারে কুপন ছাড় প্রযোজ্য নয়।',
      errorEn: 'Coupon discount cannot be applied to this order.',
    };
  }

  return {
    valid: true,
    coupon: found,
    discountAmount,
    errorBn: '',
    errorEn: '',
  };
}

export interface PrepPreset {
  bn: string;
  en: string;
}

export function getPrepPresetsForMarket(market: MarketKey): PrepPreset[] {
  if (market === 'fish') {
    return [
      { bn: 'কেটে ও পরিষ্কার করে দিন', en: 'Cut & cleaned' },
      { bn: 'আস্ত দিন', en: 'Whole' },
      { bn: 'মাঝারি পিস', en: 'Medium pieces' },
      { bn: 'বড় পিস', en: 'Large pieces' },
      { bn: 'পেটি/গাদা আলাদা', en: 'Separate belly & steak' },
    ];
  }
  if (market === 'meat') {
    return [
      { bn: 'মাঝারি পিস', en: 'Medium pieces' },
      { bn: 'ছোট পিস (ভুনা কাট)', en: 'Small pieces (curry cut)' },
      { bn: 'বড় পিস (বিরিয়ানি কাট)', en: 'Large pieces (biryani cut)' },
      { bn: 'চর্বি কম দিন', en: 'Less fat' },
      { bn: 'কিমা / বোনলেস', en: 'Minced / boneless' },
    ];
  }
  if (market === 'fruit') {
    return [
      { bn: 'খাওয়ার মতো পাকা', en: 'Ready to eat ripe' },
      { bn: 'আধাপাকা দিন', en: 'Half-ripe' },
      { bn: 'মাঝারি সাইজ', en: 'Medium size' },
    ];
  }
  if (market === 'ready_to_cook') {
    return [
      { bn: 'চিকন কুচি', en: 'Finely chopped' },
      { bn: 'মাঝারি টুকরা', en: 'Medium diced' },
      { bn: 'বড় টুকরা', en: 'Large chunks' },
      { bn: 'সাধারণ কাট', en: 'Standard cut' },
    ];
  }
  return [
    { bn: 'তাজা বাছাই করে দিন', en: 'Pick fresh ones' },
    { bn: 'মাঝারি সাইজ', en: 'Medium size' },
    { bn: 'ছোট সাইজ', en: 'Small size' },
    { bn: 'পাকা দিন', en: 'Ripe' },
    { bn: 'কাঁচা/কচি দিন', en: 'Tender / raw' },
  ];
}

// Per-user Favorites stored cleanly in localStorage
const favKey = (userId?: string | null) => `sobjiwala_favorites_v1_${userId || 'guest'}`;

export function loadFavorites(userId?: string | null): string[] {
  try {
    const raw = window.localStorage.getItem(favKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[], userId?: string | null): void {
  try {
    const unique = Array.from(new Set(ids));
    window.localStorage.setItem(favKey(userId), JSON.stringify(unique));
  } catch {
    // ignore storage errors
  }
}

// Client-side image compression for Quick List photos (keeps payload compact & fast)
export function compressImageToDataUrl(file: File, maxDim = 960, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('সঠিক ছবির ফাইল নির্বাচন করুন।'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ছবি প্রসেস করা যায়নি।'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// Wholesale Purchase List Aggregation
export interface WholesaleItemRow {
  productId: string;
  name: string;
  market: MarketKey;
  unit: VegUnit;
  totalQty: number;
  orderCount: number;
  unitCost: number;
  estimatedCost: number;
  sellPrice: number;
  prepNotes: string[];
}

export function buildWholesalePurchaseList(
  orders: Order[],
  products: Product[],
  productCosts: Record<string, number> | undefined,
  includeOnTheWay: boolean
): {
  rows: WholesaleItemRow[];
  totalOrders: number;
  totalEstimatedCost: number;
  missingCostCount: number;
} {
  const allowedStatuses = includeOnTheWay
    ? new Set(['pending', 'accepted', 'on_the_way'])
    : new Set(['pending', 'accepted']);

  const productMap = new Map<string, Product>();
  products.forEach((p) => productMap.set(p.id, p));

  const targetOrders = orders.filter((o) => allowedStatuses.has(o.status));
  const agg = new Map<
    string,
    {
      productId: string;
      name: string;
      market: MarketKey;
      unit: VegUnit;
      totalQty: number;
      orderIds: Set<string>;
      unitCost: number;
      sellPrice: number;
      prepNotes: Set<string>;
    }
  >();

  for (const order of targetOrders) {
    for (const item of order.items) {
      const prod = productMap.get(item.productId);
      const key = `${item.productId}__${item.unit}`;
      const market: MarketKey = prod ? getProductMarket(prod) : 'veg';
      const unitCost = Math.max(0, Number(productCosts?.[item.productId] ?? 0));
      const sellPrice = prod ? prod.price : item.price;

      const existing = agg.get(key);
      if (existing) {
        existing.totalQty = Number((existing.totalQty + Number(item.qty || 0)).toFixed(2));
        existing.orderIds.add(order.id);
        if (item.prepNote?.trim()) existing.prepNotes.add(item.prepNote.trim());
      } else {
        const prepNotes = new Set<string>();
        if (item.prepNote?.trim()) prepNotes.add(item.prepNote.trim());
        agg.set(key, {
          productId: item.productId,
          name: prod?.name || item.name,
          market,
          unit: item.unit,
          totalQty: Number(Number(item.qty || 0).toFixed(2)),
          orderIds: new Set([order.id]),
          unitCost,
          sellPrice,
          prepNotes,
        });
      }
    }
  }

  const marketOrder: MarketKey[] = ['veg', 'fish', 'meat', 'fruit', 'ready_to_cook'];
  const rows: WholesaleItemRow[] = Array.from(agg.values())
    .map((entry) => ({
      productId: entry.productId,
      name: entry.name,
      market: entry.market,
      unit: entry.unit,
      totalQty: entry.totalQty,
      orderCount: entry.orderIds.size,
      unitCost: entry.unitCost,
      estimatedCost: roundMoney(entry.totalQty * entry.unitCost),
      sellPrice: entry.sellPrice,
      prepNotes: Array.from(entry.prepNotes),
    }))
    .sort((a, b) => {
      const mDiff = marketOrder.indexOf(a.market) - marketOrder.indexOf(b.market);
      if (mDiff !== 0) return mDiff;
      return b.totalQty - a.totalQty;
    });

  const totalEstimatedCost = roundMoney(rows.reduce((sum, r) => sum + r.estimatedCost, 0));
  const missingCostCount = rows.filter((r) => r.unitCost <= 0).length;

  return {
    rows,
    totalOrders: targetOrders.length,
    totalEstimatedCost,
    missingCostCount,
  };
}

// Profit Report Calculation
export type ProfitRange = 'today' | '7d' | '30d' | 'all';

export interface ProductProfitRow {
  productId: string;
  name: string;
  unit: VegUnit;
  market: MarketKey;
  qtySold: number;
  revenue: number;
  costPrice: number;
  totalCost: number;
  profit: number;
  marginPercent: number;
  hasCostPrice: boolean;
}

export interface ProfitReportSummary {
  ordersCount: number;
  totalSalesRevenue: number;
  totalDeliveryIncome: number;
  totalPointsDiscount: number;
  totalProductCost: number;
  grossProfit: number;
  netProfitWithDelivery: number;
  marginPercent: number;
  missingCostItemsCount: number;
  productRows: ProductProfitRow[];
}

export function buildProfitReport(
  orders: Order[],
  products: Product[],
  productCosts: Record<string, number> | undefined,
  range: ProfitRange
): ProfitReportSummary {
  const now = new Date();
  const cutoffMs =
    range === '7d'
      ? now.getTime() - 7 * 86400000
      : range === '30d'
      ? now.getTime() - 30 * 86400000
      : 0;

  const productMap = new Map<string, Product>();
  products.forEach((p) => productMap.set(p.id, p));

  const validOrders = orders.filter((o) => {
    if (o.status !== 'delivered') return false;
    const d = parseDateValue(o.deliveredAt || o.createdAt);
    if (!d) return range === 'all';
    if (range === 'today') return isSameDay(d, now);
    if (range === '7d' || range === '30d') return d.getTime() >= cutoffMs;
    return true;
  });

  let totalSalesRevenue = 0;
  let totalDeliveryIncome = 0;
  let totalPointsDiscount = 0;

  const prodAgg = new Map<
    string,
    {
      productId: string;
      name: string;
      unit: VegUnit;
      market: MarketKey;
      qtySold: number;
      revenue: number;
      costPrice: number;
      totalCost: number;
    }
  >();

  for (const order of validOrders) {
    totalSalesRevenue += Number(order.subtotal || 0);
    totalDeliveryIncome += Number(order.deliveryCharge || 0);
    totalPointsDiscount += Number(order.pointsDiscount || 0);

    for (const item of order.items) {
      const prod = productMap.get(item.productId);
      const market: MarketKey = prod ? getProductMarket(prod) : 'veg';
      const costPrice = Math.max(0, Number(productCosts?.[item.productId] ?? 0));
      const qtyVal = Number(item.qty || 0);
      const lineRev = Number(item.lineTotal || qtyVal * Number(item.price || 0));
      const lineCost = costPrice * qtyVal;

      const existing = prodAgg.get(item.productId);
      if (existing) {
        existing.qtySold = Number((existing.qtySold + qtyVal).toFixed(2));
        existing.revenue += lineRev;
        existing.totalCost += lineCost;
      } else {
        prodAgg.set(item.productId, {
          productId: item.productId,
          name: prod?.name || item.name,
          unit: item.unit,
          market,
          qtySold: Number(qtyVal.toFixed(2)),
          revenue: lineRev,
          costPrice,
          totalCost: lineCost,
        });
      }
    }
  }

  const productRows: ProductProfitRow[] = Array.from(prodAgg.values())
    .map((entry) => {
      const revenue = roundMoney(entry.revenue);
      const totalCost = roundMoney(entry.totalCost);
      const hasCostPrice = entry.costPrice > 0;
      const profit = hasCostPrice ? roundMoney(revenue - totalCost) : 0;
      const marginPercent = hasCostPrice && revenue > 0 ? Math.round((profit / revenue) * 100) : 0;
      return {
        productId: entry.productId,
        name: entry.name,
        unit: entry.unit,
        market: entry.market,
        qtySold: entry.qtySold,
        revenue,
        costPrice: entry.costPrice,
        totalCost,
        profit,
        marginPercent,
        hasCostPrice,
      };
    })
    .sort((a, b) => b.profit - a.profit);

  const trackedRevenue = productRows
    .filter((r) => r.hasCostPrice)
    .reduce((sum, r) => sum + r.revenue, 0);
  const totalProductCost = roundMoney(productRows.reduce((sum, r) => sum + r.totalCost, 0));
  const grossProfit = roundMoney(trackedRevenue - totalProductCost);
  const netProfitWithDelivery = roundMoney(
    grossProfit + totalDeliveryIncome - totalPointsDiscount
  );
  const marginPercent = trackedRevenue > 0 ? Math.round((grossProfit / trackedRevenue) * 100) : 0;
  const missingCostItemsCount = productRows.filter((r) => !r.hasCostPrice).length;

  return {
    ordersCount: validOrders.length,
    totalSalesRevenue: roundMoney(totalSalesRevenue),
    totalDeliveryIncome: roundMoney(totalDeliveryIncome),
    totalPointsDiscount: roundMoney(totalPointsDiscount),
    totalProductCost,
    grossProfit,
    netProfitWithDelivery,
    marginPercent,
    missingCostItemsCount,
    productRows,
  };
}
