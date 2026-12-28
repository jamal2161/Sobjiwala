import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_AREAS_CONFIG,
  DEFAULT_COMBOS,
  DEFAULT_CUSTOMER_INTRO,
  DEFAULT_DELIVERY_MODES,
  DEFAULT_POLICIES,
  DEFAULT_PROMO,
  DEFAULT_REFERRAL_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_SHOP_CLOSED_NOTICE,
  type AdminMember,
  type AppUser,
  type AreaZone,
  type AreasConfig,
  type AutoBasket,
  type AutoBasketFrequency,
  type AutoBasketItem,
  type ComboPackage,
  type CouponCode,
  type CustomerIntroConfig,
  type CustomerIntroFitMode,
  type CustomerIntroMode,
  type DeliveryMode,
  type FeedbackItem,
  type Order,
  type OrderItem,
  type OrderMessage,
  type OrderMessageSenderRole,
  type PoliciesConfig,
  type PolicyKey,
  type Product,
  type ProductDiscountConfig,
  type PromoAd,
  type PromoHistoryEntry,
  type PromoTheme,
  type PublicReviewItem,
  type QuickOrderRequest,
  type QuickOrderStatus,
  type ReferralRecord,
  type ReferralSettings,
  type ReferralStatus,
  type Rider,
  type RiderCashHandover,
  type SavedAddress,
  type ShopSettings,
} from '../types';
import { detectAppPortal, type AppPortal } from '../utils/appRoute';
import { sanitizeCustomerIconUrl } from '../utils/customerIcon';

export const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ||
  'https://jayslnavxfszzopzihad.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  'sb_publishable_iJ23NnHrtUU7hwS1FpIc1w_z5tYiwhG';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'romjan147@gmail.com';

export const ACTIVE_PORTAL: AppPortal = detectAppPortal();

export function getAuthStorageKey(portal: AppPortal = ACTIVE_PORTAL): string {
  // Match Supabase JS v2's default key for customer so existing customers stay signed in.
  // Use isolated keys for admin and rider so all three portals can stay logged in
  // simultaneously on the same phone (different tabs or installed PWAs).
  let projectRef = 'sobjiwala';
  try {
    const firstPart = new URL(SUPABASE_URL).hostname.split('.')[0];
    if (firstPart) projectRef = firstPart;
  } catch {
    // Fallback prefix
  }
  if (portal === 'admin') return `sb-${projectRef}-auth-token-admin`;
  if (portal === 'rider') return `sb-${projectRef}-auth-token-rider`;
  return `sb-${projectRef}-auth-token`;
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: getAuthStorageKey(ACTIVE_PORTAL),
  },
});

export function isSchemaMissingError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    Boolean(e.message?.includes('does not exist')) ||
    Boolean(e.message?.includes('schema cache'))
  );
}

export function isPermissionDeniedError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  return (
    e.code === '42501' ||
    Boolean(e.message?.toLowerCase().includes('permission denied'))
  );
}

export const SUPABASE_GRANTS_FIX_SQL = `grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.admin_emails,
  public.profiles,
  public.addresses,
  public.products,
  public.price_history,
  public.orders,
  public.settings
to authenticated, service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, anon, service_role;`;

export const SUPABASE_FEEDBACK_SQL = `create table if not exists public.feedback (
  id text primary key default gen_random_uuid()::text,
  type text not null check (type in ('review', 'complaint')),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null check (char_length(customer_name) >= 1 and char_length(customer_name) <= 100),
  customer_phone text not null default '',
  customer_email text not null default '',
  order_id text not null default '',
  order_number text not null default '',
  rating integer check (
    (type = 'review' and rating is not null and rating >= 1 and rating <= 5)
    or (type = 'complaint' and rating is null)
  ),
  subject text not null default '' check (char_length(subject) <= 120),
  message text not null check (char_length(message) >= 3 and char_length(message) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  is_hidden boolean not null default false,
  admin_reply text not null default '' check (char_length(admin_reply) <= 1000),
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.feedback add column if not exists is_hidden boolean not null default false;

create index if not exists idx_feedback_user_created on public.feedback (user_id, created_at desc);
create index if not exists idx_feedback_type_status on public.feedback (type, status, created_at desc);
create index if not exists idx_feedback_public_reviews on public.feedback (type, is_hidden, created_at desc);

create or replace function public.protect_feedback_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Permission denied: only admin can update feedback';
  end if;
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.type is distinct from old.type then
    raise exception 'Permission denied: feedback identity cannot be changed';
  end if;
  if new.admin_reply is distinct from old.admin_reply and new.admin_reply <> '' then
    new.replied_at := coalesce(new.replied_at, now());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_feedback_updates on public.feedback;
create trigger trg_protect_feedback_updates
  before update on public.feedback
  for each row execute procedure public.protect_feedback_updates();

alter table public.feedback enable row level security;

drop policy if exists "feedback_select_own_or_admin" on public.feedback;
create policy "feedback_select_own_or_admin" on public.feedback
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "feedback_insert_own" on public.feedback;
create policy "feedback_insert_own" on public.feedback
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and admin_reply = '' and coalesce(is_hidden, false) = false);

drop policy if exists "feedback_update_admin" on public.feedback;
create policy "feedback_update_admin" on public.feedback
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "feedback_delete_admin" on public.feedback;
create policy "feedback_delete_admin" on public.feedback
  for delete to authenticated
  using (public.is_admin());

insert into public.settings (id, is_open, shop_name, phone, whatsapp, paid_delivery_charge, free_delivery_min_order, delivery_slots, price_step, reminder_minutes)
values ('reviews_config', true, '__reviews_config__', '', '', 0, 0, '[]'::jsonb, 5, 10)
on conflict (id) do nothing;

create or replace function public.get_public_reviews()
returns table (
  id text,
  customer_name text,
  rating integer,
  message text,
  admin_reply text,
  replied_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    f.id,
    f.customer_name,
    f.rating,
    f.message,
    f.admin_reply,
    f.replied_at,
    f.created_at
  from public.feedback f
  where f.type = 'review'
    and coalesce(f.is_hidden, false) = false
    and coalesce((select s.is_open from public.settings s where s.id = 'reviews_config'), true) = true
  order by f.created_at desc
  limit 100;
$$;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on table public.feedback to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, anon, service_role;
grant execute on function public.get_public_reviews() to authenticated, anon, service_role;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'feedback'
  ) then
    alter publication supabase_realtime add table public.feedback;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'settings'
  ) then
    alter publication supabase_realtime add table public.settings;
  end if;
end $$;`;

export function formatDisplayEmail(email?: string | null): string {
  const clean = (email || '').trim();
  if (!clean) return '';
  if (clean.toLowerCase().endsWith('@sobjiwala.app')) return '';
  return clean;
}

// ---- Row Mappers (snake_case DB rows <-> camelCase UI types) ----

export function mapProfileRow(row: Record<string, unknown>): AppUser {
  const roleVal = row.role === 'admin' ? 'admin' : row.role === 'rider' ? 'rider' : 'customer';
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? 'কাস্টমার'),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    role: roleVal,
    avatarUrl: String(row.avatar_url ?? ''),
    loyaltyPoints: Math.max(0, Math.floor(Number(row.loyalty_points ?? 0))),
    referralCode: String(row.referral_code ?? '').trim().toUpperCase(),
    referredBy: (row.referred_by as string | null) ?? null,
    referralHidden: Boolean(row.referral_hidden),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapRiderRow(row: Record<string, unknown>): Rider {
  return {
    id: String(row.id ?? ''),
    userId: (row.user_id as string | null) ?? null,
    name: String(row.name ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    isActive: typeof row.is_active === 'boolean' ? row.is_active : true,
    addedBy: String(row.added_by ?? 'admin'),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapAdminEmailRow(row: Record<string, unknown>): AdminMember {
  return {
    id: String(row.email ?? ''),
    name: String(row.name ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    addedBy: String(row.added_by ?? 'admin'),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapAddressRow(row: Record<string, unknown>): SavedAddress {
  return {
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    label: String(row.label ?? 'বাসা'),
    addressText: String(row.address_text ?? ''),
    lat: Number(row.lat ?? 23.8103),
    lng: Number(row.lng ?? 90.4125),
    isDefault: Boolean(row.is_default),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapProductRow(row: Record<string, unknown>): Product {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    imageUrl: String(row.image_url ?? ''),
    iconKey: String(row.icon_key ?? 'potato'),
    category: (row.category as Product['category']) ?? 'fruit',
    unit: (row.unit as Product['unit']) ?? 'kg',
    price: Number(row.price ?? 0),
    yesterdayPrice: Number(row.yesterday_price ?? 0),
    minOrder: Number(row.min_order ?? 0.25),
    stockQty: Number(row.stock_qty ?? -1),
    isAvailable: Boolean(row.is_available),
    isHidden: Boolean(row.is_hidden),
    sortOrder: Number(row.sort_order ?? 0),
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapOrderRow(row: Record<string, unknown>): Order {
  return {
    id: String(row.id ?? ''),
    orderNumber: String(row.order_number ?? ''),
    userId: String(row.user_id ?? ''),
    customerName: String(row.customer_name ?? ''),
    customerPhone: String(row.customer_phone ?? ''),
    items: Array.isArray(row.items) ? (row.items as OrderItem[]) : [],
    subtotal: Number(row.subtotal ?? 0),
    deliveryType: row.delivery_type === 'paid' ? 'paid' : 'free',
    deliverySlot: String(row.delivery_slot ?? ''),
    deliveryCharge: Number(row.delivery_charge ?? 0),
    pointsRedeemed: Math.max(0, Math.floor(Number(row.points_redeemed ?? 0))),
    pointsDiscount: Math.max(0, Math.round(Number(row.points_discount ?? 0))),
    pointsEarned: Math.max(0, Math.floor(Number(row.points_earned ?? 0))),
    total: Number(row.total ?? 0),
    addressText: String(row.address_text ?? ''),
    lat: Number(row.lat ?? 23.8103),
    lng: Number(row.lng ?? 90.4125),
    note: String(row.note ?? ''),
    paymentMethod: (row.payment_method as Order['paymentMethod']) ?? 'cod',
    status: (row.status as Order['status']) ?? 'pending',
    cancelReason: String(row.cancel_reason ?? ''),
    cancelledBy: (row.cancelled_by as string | null) ?? null,
    riderId: (row.rider_id as string | null) ?? null,
    riderName: String(row.rider_name ?? ''),
    riderPhone: String(row.rider_phone ?? ''),
    createdAt: (row.created_at as string | null) ?? null,
    acceptedAt: (row.accepted_at as string | null) ?? null,
    dispatchedAt: (row.dispatched_at as string | null) ?? null,
    deliveredAt: (row.delivered_at as string | null) ?? null,
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapSettingsRow(row: Record<string, unknown>): ShopSettings {
  return {
    isOpen: typeof row.is_open === 'boolean' ? row.is_open : DEFAULT_SETTINGS.isOpen,
    shopName: String(row.shop_name ?? DEFAULT_SETTINGS.shopName),
    phone: String(row.phone ?? DEFAULT_SETTINGS.phone),
    whatsapp: String(row.whatsapp ?? DEFAULT_SETTINGS.whatsapp),
    paidDeliveryCharge: Number(row.paid_delivery_charge ?? DEFAULT_SETTINGS.paidDeliveryCharge),
    freeDeliveryMinOrder: Number(row.free_delivery_min_order ?? DEFAULT_SETTINGS.freeDeliveryMinOrder),
    deliverySlots: Array.isArray(row.delivery_slots)
      ? (row.delivery_slots as string[])
      : DEFAULT_SETTINGS.deliverySlots,
    priceStep: Number(row.price_step ?? DEFAULT_SETTINGS.priceStep),
    reminderMinutes: Number(row.reminder_minutes ?? DEFAULT_SETTINGS.reminderMinutes),
    loyaltyEnabled:
      typeof row.loyalty_enabled === 'boolean'
        ? row.loyalty_enabled
        : DEFAULT_SETTINGS.loyaltyEnabled,
    loyaltyPointsUnit: Math.max(
      1,
      Math.floor(Number(row.loyalty_points_unit ?? DEFAULT_SETTINGS.loyaltyPointsUnit))
    ),
    loyaltyMoneyValue: Math.max(
      1,
      Math.floor(Number(row.loyalty_money_value ?? DEFAULT_SETTINGS.loyaltyMoneyValue))
    ),
    loyaltyEarnSpendUnit: Math.max(
      1,
      Math.floor(Number(row.loyalty_earn_spend_unit ?? DEFAULT_SETTINGS.loyaltyEarnSpendUnit))
    ),
    loyaltyEarnPoints: Math.max(
      0,
      Math.floor(Number(row.loyalty_earn_points ?? DEFAULT_SETTINGS.loyaltyEarnPoints))
    ),
    discountEnabled: DEFAULT_SETTINGS.discountEnabled,
    discountStartAt: null,
    discountEndAt: null,
    discountReminderVersion: 0,
    shopClosedNotice: DEFAULT_SETTINGS.shopClosedNotice,
    productDiscounts: {},
    deliveryModes: DEFAULT_DELIVERY_MODES.map((m) => ({ ...m })),
    policies: {
      terms: { ...DEFAULT_POLICIES.terms },
      privacy: { ...DEFAULT_POLICIES.privacy },
      refund: { ...DEFAULT_POLICIES.refund },
      delivery: { ...DEFAULT_POLICIES.delivery },
    },
    areasConfig: { ...DEFAULT_AREAS_CONFIG, areas: [], userAreaMap: {} },
    coupons: [],
    productCosts: {},
    adminDashboardOrder: [],
    lastPriceUpdateAt: (row.last_price_update_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function isMissingColumnError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  const msg = String(e.message || '').toLowerCase();
  return (
    e.code === '42703' ||
    e.code === 'PGRST204' ||
    msg.includes('column') && msg.includes('does not exist') ||
    msg.includes('could not find') && msg.includes('column')
  );
}

/** Merge optional `settings` row `id = 'loyalty'` fallback meta when columns aren't migrated yet */
export function mergeLoyaltyMetaRow(
  settings: ShopSettings,
  loyaltyRow?: Record<string, unknown> | null
): ShopSettings {
  if (!loyaltyRow) return settings;
  const slots = Array.isArray(loyaltyRow.delivery_slots) ? loyaltyRow.delivery_slots : [];
  const meta =
    slots.length > 0 && slots[0] && typeof slots[0] === 'object'
      ? (slots[0] as Record<string, unknown>)
      : null;
  if (!meta) return settings;
  return {
    ...settings,
    loyaltyEnabled:
      typeof meta.loyaltyEnabled === 'boolean' ? meta.loyaltyEnabled : settings.loyaltyEnabled,
    loyaltyPointsUnit: Math.max(
      1,
      Math.floor(Number(meta.loyaltyPointsUnit ?? settings.loyaltyPointsUnit))
    ),
    loyaltyMoneyValue: Math.max(
      1,
      Math.floor(Number(meta.loyaltyMoneyValue ?? settings.loyaltyMoneyValue))
    ),
    loyaltyEarnSpendUnit: Math.max(
      1,
      Math.floor(Number(meta.loyaltyEarnSpendUnit ?? settings.loyaltyEarnSpendUnit))
    ),
    loyaltyEarnPoints: Math.max(
      0,
      Math.floor(Number(meta.loyaltyEarnPoints ?? settings.loyaltyEarnPoints))
    ),
  };
}

export function buildLoyaltyMetaPayload(settings: Pick<
  ShopSettings,
  | 'loyaltyEnabled'
  | 'loyaltyPointsUnit'
  | 'loyaltyMoneyValue'
  | 'loyaltyEarnSpendUnit'
  | 'loyaltyEarnPoints'
>) {
  return {
    id: 'loyalty',
    is_open: settings.loyaltyEnabled,
    shop_name: 'Loyalty Config',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: settings.loyaltyPointsUnit,
    free_delivery_min_order: settings.loyaltyMoneyValue,
    delivery_slots: [
      {
        loyaltyEnabled: settings.loyaltyEnabled,
        loyaltyPointsUnit: settings.loyaltyPointsUnit,
        loyaltyMoneyValue: settings.loyaltyMoneyValue,
        loyaltyEarnSpendUnit: settings.loyaltyEarnSpendUnit,
        loyaltyEarnPoints: settings.loyaltyEarnPoints,
      },
    ],
    price_step: settings.loyaltyEarnSpendUnit,
    reminder_minutes: settings.loyaltyEarnPoints,
    updated_at: new Date().toISOString(),
  };
}

export function mapPromoRow(row: Record<string, unknown> | null | undefined): PromoAd {
  if (!row) return { ...DEFAULT_PROMO, history: [] };
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const meta =
    slots.length > 0 && slots[0] && typeof slots[0] === 'object'
      ? (slots[0] as Record<string, unknown>)
      : {};
  const rawTheme = String(meta.theme ?? 'green');
  const theme: PromoTheme =
    rawTheme === 'amber' ? 'amber' : rawTheme === 'red' ? 'red' : 'green';
  const rawHistory = Array.isArray(meta.history) ? meta.history : [];
  const history: PromoHistoryEntry[] = rawHistory
    .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
    .slice(0, 5)
    .map((h) => ({
      version: Number(h.version ?? 0),
      badge: String(h.badge ?? 'আজকের অফার'),
      title: String(h.title ?? ''),
      message: String(h.message ?? ''),
      publishedAt: String(h.publishedAt ?? ''),
    }));

  return {
    isActive: typeof row.is_open === 'boolean' ? row.is_open : Boolean(meta.isActive),
    badge: String(meta.badge ?? row.phone ?? DEFAULT_PROMO.badge),
    title: String(meta.title ?? row.shop_name ?? ''),
    message: String(meta.message ?? row.whatsapp ?? ''),
    imageUrl: String(meta.imageUrl ?? ''),
    ctaLabel: String(meta.ctaLabel ?? DEFAULT_PROMO.ctaLabel ?? 'অফার দেখুন'),
    theme,
    version: Number(meta.version ?? row.price_step ?? 0),
    publishedAt: (meta.publishedAt as string | null) ?? (row.last_price_update_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
    history,
  };
}

export function buildPromoRowPayload(promo: PromoAd) {
  const nowIso = new Date().toISOString();
  const payloadMeta = {
    isActive: promo.isActive,
    badge: promo.badge.trim().slice(0, 40) || 'আজকের অফার',
    title: promo.title.trim().slice(0, 120),
    message: promo.message.trim().slice(0, 400),
    imageUrl: promo.imageUrl.slice(0, 280000),
    ctaLabel: (promo.ctaLabel || 'অফার দেখুন').trim().slice(0, 40),
    theme: promo.theme,
    version: promo.version,
    publishedAt: promo.publishedAt || nowIso,
    history: promo.history.slice(0, 5),
  };

  return {
    id: 'promo',
    is_open: promo.isActive,
    shop_name: payloadMeta.title || 'বিজ্ঞাপন',
    phone: payloadMeta.badge,
    whatsapp: payloadMeta.message.slice(0, 200),
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [payloadMeta],
    price_step: Math.max(1, promo.version),
    reminder_minutes: 10,
    last_price_update_at: payloadMeta.publishedAt,
    updated_at: nowIso,
  };
}

export function mapFeedbackRow(row: Record<string, unknown>): FeedbackItem {
  const typeVal = row.type === 'complaint' ? 'complaint' : 'review';
  const statusVal =
    row.status === 'resolved'
      ? 'resolved'
      : row.status === 'reviewed'
      ? 'reviewed'
      : 'open';
  const ratingNum =
    row.rating === null || row.rating === undefined || Number.isNaN(Number(row.rating))
      ? null
      : Number(row.rating);

  return {
    id: String(row.id ?? ''),
    type: typeVal,
    userId: String(row.user_id ?? ''),
    customerName: String(row.customer_name ?? 'কাস্টমার'),
    customerPhone: String(row.customer_phone ?? ''),
    customerEmail: String(row.customer_email ?? ''),
    orderId: String(row.order_id ?? ''),
    orderNumber: String(row.order_number ?? ''),
    rating: typeVal === 'review' ? ratingNum : null,
    subject: String(row.subject ?? ''),
    message: String(row.message ?? ''),
    status: statusVal,
    isHidden: Boolean(row.is_hidden),
    adminReply: String(row.admin_reply ?? ''),
    repliedAt: (row.replied_at as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapPublicReviewRow(row: Record<string, unknown>): PublicReviewItem {
  return {
    id: String(row.id ?? ''),
    customerName: String(row.customer_name ?? 'কাস্টমার'),
    rating: Math.min(5, Math.max(1, Math.round(Number(row.rating ?? 5)))),
    message: String(row.message ?? ''),
    adminReply: String(row.admin_reply ?? ''),
    repliedAt: (row.replied_at as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function buildReviewsConfigPayload(enabled: boolean) {
  return {
    id: 'reviews_config',
    is_open: enabled,
    shop_name: '__reviews_config__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapCustomerIntroRow(
  row?: Record<string, unknown> | null
): CustomerIntroConfig {
  if (!row) return { ...DEFAULT_CUSTOMER_INTRO };
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const meta =
    slots.length > 0 && slots[0] && typeof slots[0] === 'object'
      ? (slots[0] as Record<string, unknown>)
      : {};
  const rawMode = String(meta.mode ?? 'cartoon');
  const mode: CustomerIntroMode =
    rawMode === 'image' || rawMode === 'video' || rawMode === 'off'
      ? rawMode
      : 'cartoon';
  const fitMode: CustomerIntroFitMode =
    meta.fitMode === 'cover' ? 'cover' : 'contain';
  const skipRaw = Number(meta.skipAfterSeconds ?? row.reminder_minutes ?? 2);
  const autoRaw = Number(meta.autoCloseSeconds ?? row.price_step ?? 6);
  const isOpen = typeof row.is_open === 'boolean' ? row.is_open : true;

  return {
    mode: !isOpen ? 'off' : mode,
    mediaUrl: String(meta.mediaUrl ?? ''),
    fitMode,
    title: String(meta.title ?? ''),
    subtitle: String(meta.subtitle ?? ''),
    skipAfterSeconds: Math.min(5, Math.max(0, Number.isFinite(skipRaw) ? Math.round(skipRaw) : 2)),
    autoCloseSeconds: Math.min(15, Math.max(3, Number.isFinite(autoRaw) ? Math.round(autoRaw) : 6)),
    muted: typeof meta.muted === 'boolean' ? meta.muted : true,
    appIconUrl: sanitizeCustomerIconUrl(meta.appIconUrl),
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function buildCustomerIntroPayload(config: CustomerIntroConfig) {
  const nowIso = new Date().toISOString();
  const skipAfterSeconds = Math.min(5, Math.max(0, Math.round(config.skipAfterSeconds || 0)));
  const autoCloseSeconds = Math.min(15, Math.max(3, Math.round(config.autoCloseSeconds || 6)));
  const cleanMediaUrl =
    config.mode === 'image'
      ? config.mediaUrl.trim().slice(0, 420000)
      : config.mediaUrl.trim().slice(0, 2000);
  const cleanAppIconUrl = sanitizeCustomerIconUrl(config.appIconUrl);

  return {
    id: 'customer_intro',
    is_open: config.mode !== 'off',
    shop_name: '__customer_intro__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [
      {
        mode: config.mode,
        mediaUrl: cleanMediaUrl,
        fitMode: config.fitMode === 'cover' ? 'cover' : 'contain',
        title: config.title.trim().slice(0, 100),
        subtitle: config.subtitle.trim().slice(0, 200),
        skipAfterSeconds,
        autoCloseSeconds,
        muted: Boolean(config.muted),
        appIconUrl: cleanAppIconUrl,
      },
    ],
    price_step: autoCloseSeconds,
    reminder_minutes: skipAfterSeconds,
    updated_at: nowIso,
  };
}

export function mapOrderMessageRow(row: Record<string, unknown>): OrderMessage {
  const role: OrderMessageSenderRole =
    row.sender_role === 'rider' ? 'rider' : 'customer';
  const rawMessage = String(row.message ?? '');
  const isMissed =
    row.message_type === 'missed_call' ||
    (rawMessage.startsWith('📞') &&
      (rawMessage.includes('মিসড কল') || rawMessage.toLowerCase().includes('missed call')));
  return {
    id: String(row.id ?? ''),
    orderId: String(row.order_id ?? ''),
    senderId: String(row.sender_id ?? ''),
    senderRole: role,
    senderName: String(row.sender_name ?? ''),
    message: rawMessage,
    messageType: isMissed ? 'missed_call' : 'text',
    readAt: (row.read_at as string | null) ?? null,
    readBy: (row.read_by as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export const SUPABASE_ORDER_MESSAGES_SQL = `-- Order-Scoped Customer <-> Rider Chat Migration SQL (with Missed Call & Read Receipts)
create table if not exists public.order_messages (
  id text primary key default gen_random_uuid()::text,
  order_id text not null references public.orders(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer', 'rider')),
  sender_name text not null default '' check (char_length(sender_name) <= 100),
  message text not null check (char_length(btrim(message)) >= 1 and char_length(message) <= 600),
  message_type text not null default 'text' check (message_type in ('text', 'missed_call')),
  read_at timestamptz,
  read_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.order_messages add column if not exists message_type text not null default 'text';
alter table public.order_messages add column if not exists read_at timestamptz;
alter table public.order_messages add column if not exists read_by uuid references auth.users(id) on delete set null;

create index if not exists idx_order_messages_order_created
  on public.order_messages (order_id, created_at asc);

create index if not exists idx_order_messages_sender_created
  on public.order_messages (sender_id, created_at desc);

create index if not exists idx_order_messages_unread
  on public.order_messages (order_id, sender_id) where read_at is null;

create or replace function public.validate_order_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if new.sender_id is distinct from auth.uid() then
    raise exception 'Permission denied: sender_id mismatch';
  end if;
  select id, user_id, rider_id, status into o from public.orders where id = new.order_id;
  if not found then
    raise exception 'Order not found';
  end if;
  if o.rider_id is null then
    raise exception 'No rider is assigned to this order yet';
  end if;
  if o.status not in ('accepted', 'on_the_way') then
    raise exception 'Chat is closed for this order status (%)', o.status;
  end if;
  if auth.uid() = o.user_id then
    new.sender_role := 'customer';
  elsif auth.uid() = o.rider_id then
    new.sender_role := 'rider';
  else
    raise exception 'Permission denied: only the customer and currently assigned rider can message';
  end if;
  new.message_type := case when new.message_type = 'missed_call' then 'missed_call' else 'text' end;
  new.message := btrim(new.message);
  if char_length(new.message) < 1 then
    raise exception 'Message cannot be empty';
  end if;
  new.sender_name := left(coalesce(btrim(new.sender_name), ''), 100);
  new.read_at := null;
  new.read_by := null;
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists trg_validate_order_message_insert on public.order_messages;
create trigger trg_validate_order_message_insert
  before insert on public.order_messages
  for each row execute procedure public.validate_order_message_insert();

create or replace function public.protect_order_message_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if new.id is distinct from old.id
     or new.order_id is distinct from old.order_id
     or new.sender_id is distinct from old.sender_id
     or new.sender_role is distinct from old.sender_role
     or new.sender_name is distinct from old.sender_name
     or new.message is distinct from old.message
     or new.message_type is distinct from old.message_type
     or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: message content cannot be edited';
  end if;
  if auth.uid() = old.sender_id then
    raise exception 'Permission denied: sender cannot mark own message as read';
  end if;
  select id, user_id, rider_id, status into o from public.orders where id = old.order_id;
  if not found or o.rider_id is null or o.status not in ('accepted', 'on_the_way') then
    raise exception 'Permission denied: order chat is not active';
  end if;
  if auth.uid() <> o.user_id and auth.uid() <> o.rider_id then
    raise exception 'Permission denied: only order participants can mark messages as read';
  end if;
  if old.read_at is not null then
    new.read_at := old.read_at;
    new.read_by := old.read_by;
  else
    new.read_at := now();
    new.read_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_order_message_updates on public.order_messages;
create trigger trg_protect_order_message_updates
  before update on public.order_messages
  for each row execute procedure public.protect_order_message_updates();

alter table public.order_messages enable row level security;

drop policy if exists "order_messages_select_participants" on public.order_messages;
create policy "order_messages_select_participants" on public.order_messages
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and (
          (o.rider_id = auth.uid() and o.status in ('accepted', 'on_the_way'))
          or (o.user_id = auth.uid())
        )
    )
  );

drop policy if exists "order_messages_insert_active" on public.order_messages;
create policy "order_messages_insert_active" on public.order_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and o.status in ('accepted', 'on_the_way')
        and (
          (o.user_id = auth.uid() and order_messages.sender_role = 'customer')
          or (o.rider_id = auth.uid() and order_messages.sender_role = 'rider')
        )
    )
  );

drop policy if exists "order_messages_mark_read_recipient" on public.order_messages;
create policy "order_messages_mark_read_recipient" on public.order_messages
  for update to authenticated
  using (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and o.status in ('accepted', 'on_the_way')
        and (o.user_id = auth.uid() or o.rider_id = auth.uid())
    )
  )
  with check (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and o.status in ('accepted', 'on_the_way')
        and (o.user_id = auth.uid() or o.rider_id = auth.uid())
    )
  );

drop policy if exists "order_messages_delete_admin" on public.order_messages;
create policy "order_messages_delete_admin" on public.order_messages
  for delete to authenticated
  using (public.is_admin());

grant usage on schema public to authenticated, service_role;
grant select, insert, delete on table public.order_messages to authenticated, service_role;
grant update (read_at, read_by) on table public.order_messages to authenticated;
grant update on table public.order_messages to service_role;
grant execute on function public.is_admin() to authenticated, anon, service_role;

alter table public.order_messages replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'order_messages'
  ) then
    alter publication supabase_realtime add table public.order_messages;
  end if;
end $$;`;

export const SUPABASE_RIDER_CASH_SQL = `create table if not exists public.rider_cash_handovers (
  id text primary key default gen_random_uuid()::text,
  rider_id uuid not null references auth.users(id) on delete cascade,
  rider_name text not null default '',
  rider_phone text not null default '',
  amount numeric not null check (amount > 0),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  admin_note text not null default '' check (char_length(admin_note) <= 300),
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_rider_cash_handovers_rider_created
  on public.rider_cash_handovers (rider_id, created_at desc);
create index if not exists idx_rider_cash_handovers_status_created
  on public.rider_cash_handovers (status, created_at desc);

create or replace function public.protect_rider_cash_handover_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Permission denied: only admin can accept or reject cash handovers';
  end if;
  if new.id is distinct from old.id
     or new.rider_id is distinct from old.rider_id
     or new.amount is distinct from old.amount then
    raise exception 'Permission denied: handover identity or amount cannot be altered';
  end if;
  if new.status in ('accepted', 'rejected') and old.status = 'pending' then
    new.accepted_by := coalesce(new.accepted_by, auth.uid());
    new.resolved_at := coalesce(new.resolved_at, now());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_rider_cash_handover_updates on public.rider_cash_handovers;
create trigger trg_protect_rider_cash_handover_updates
  before update on public.rider_cash_handovers
  for each row execute procedure public.protect_rider_cash_handover_updates();

alter table public.rider_cash_handovers enable row level security;

drop policy if exists "cash_handovers_select_own_or_admin" on public.rider_cash_handovers;
create policy "cash_handovers_select_own_or_admin" on public.rider_cash_handovers
  for select to authenticated
  using (rider_id = auth.uid() or public.is_admin());

drop policy if exists "cash_handovers_insert_rider_or_admin" on public.rider_cash_handovers;
create policy "cash_handovers_insert_rider_or_admin" on public.rider_cash_handovers
  for insert to authenticated
  with check (
    (rider_id = auth.uid() and status = 'pending' and admin_note = '')
    or public.is_admin()
  );

drop policy if exists "cash_handovers_update_admin" on public.rider_cash_handovers;
create policy "cash_handovers_update_admin" on public.rider_cash_handovers
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "cash_handovers_delete_admin" on public.rider_cash_handovers;
create policy "cash_handovers_delete_admin" on public.rider_cash_handovers
  for delete to authenticated
  using (public.is_admin());

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on table public.rider_cash_handovers to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, anon, service_role;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'rider_cash_handovers'
  ) then
    alter publication supabase_realtime add table public.rider_cash_handovers;
  end if;
end $$;`;

export function mapCashHandoverRow(row: Record<string, unknown>): RiderCashHandover {
  const statusVal =
    row.status === 'accepted'
      ? 'accepted'
      : row.status === 'rejected'
      ? 'rejected'
      : 'pending';
  return {
    id: String(row.id ?? ''),
    riderId: String(row.rider_id ?? ''),
    riderName: String(row.rider_name ?? ''),
    riderPhone: String(row.rider_phone ?? ''),
    amount: Math.max(0, Number(row.amount ?? 0)),
    note: String(row.note ?? ''),
    status: statusVal,
    adminNote: String(row.admin_note ?? ''),
    acceptedBy: (row.accepted_by as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    resolvedAt: (row.resolved_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mergeStoreConfigRow(
  settings: ShopSettings,
  configRow?: Record<string, unknown> | null
): ShopSettings {
  if (!configRow) return settings;
  const slots = Array.isArray(configRow.delivery_slots) ? configRow.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return settings;
  const meta = raw as Record<string, unknown>;

  const rawDiscounts =
    meta.productDiscounts && typeof meta.productDiscounts === 'object'
      ? (meta.productDiscounts as Record<string, unknown>)
      : {};
  const productDiscounts: Record<string, ProductDiscountConfig> = {};
  for (const [pid, val] of Object.entries(rawDiscounts)) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Record<string, unknown>;
    const typeVal = item.type === 'fixed' ? 'fixed' : 'percent';
    productDiscounts[pid] = {
      enabled: Boolean(item.enabled),
      type: typeVal,
      value: Math.max(0, Number(item.value ?? 0)),
    };
  }

  return {
    ...settings,
    discountEnabled:
      typeof meta.discountEnabled === 'boolean' ? meta.discountEnabled : settings.discountEnabled,
    discountStartAt:
      typeof meta.discountStartAt === 'string' && meta.discountStartAt.trim()
        ? meta.discountStartAt
        : null,
    discountEndAt:
      typeof meta.discountEndAt === 'string' && meta.discountEndAt.trim()
        ? meta.discountEndAt
        : null,
    discountReminderVersion: Math.max(0, Number(meta.discountReminderVersion ?? 0)),
    shopClosedNotice:
      typeof meta.shopClosedNotice === 'string' && meta.shopClosedNotice.trim()
        ? meta.shopClosedNotice
        : settings.shopClosedNotice || DEFAULT_SHOP_CLOSED_NOTICE,
    quickListEnabled:
      typeof meta.quickListEnabled === 'boolean'
        ? meta.quickListEnabled
        : settings.quickListEnabled ?? true,
    autoBasketEnabled:
      typeof meta.autoBasketEnabled === 'boolean'
        ? meta.autoBasketEnabled
        : settings.autoBasketEnabled ?? true,
    favoritesEnabled:
      typeof meta.favoritesEnabled === 'boolean'
        ? meta.favoritesEnabled
        : settings.favoritesEnabled ?? true,
    productDiscounts,
  };
}

export function buildStoreConfigPayload(config: {
  discountEnabled: boolean;
  discountStartAt?: string | null;
  discountEndAt?: string | null;
  discountReminderVersion?: number;
  shopClosedNotice: string;
  productDiscounts: Record<string, ProductDiscountConfig>;
  quickListEnabled?: boolean;
  autoBasketEnabled?: boolean;
  favoritesEnabled?: boolean;
}) {
  return {
    id: 'store_config',
    is_open: true,
    shop_name: '__store_config__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [
      {
        discountEnabled: Boolean(config.discountEnabled),
        discountStartAt: config.discountStartAt || null,
        discountEndAt: config.discountEndAt || null,
        discountReminderVersion: Math.max(0, Number(config.discountReminderVersion ?? 0)),
        shopClosedNotice: config.shopClosedNotice.trim() || DEFAULT_SHOP_CLOSED_NOTICE,
        productDiscounts: config.productDiscounts || {},
        quickListEnabled: config.quickListEnabled !== false,
        autoBasketEnabled: config.autoBasketEnabled !== false,
        favoritesEnabled: config.favoritesEnabled !== false,
      },
    ],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapDeliveryModesRow(row?: Record<string, unknown> | null): DeliveryMode[] {
  if (!row) return DEFAULT_DELIVERY_MODES.map((m) => ({ ...m }));
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return DEFAULT_DELIVERY_MODES.map((m) => ({ ...m }));
  const meta = raw as Record<string, unknown>;
  const list = Array.isArray(meta.modes) ? meta.modes : [];
  if (list.length === 0) return DEFAULT_DELIVERY_MODES.map((m) => ({ ...m }));
  const parsed: DeliveryMode[] = list
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m, idx) => ({
      id: String(m.id ?? `mode_${idx}`),
      labelBn: String(m.labelBn ?? 'ডেলিভারি'),
      labelEn: String(m.labelEn ?? 'Delivery'),
      descriptionBn: String(m.descriptionBn ?? ''),
      descriptionEn: String(m.descriptionEn ?? ''),
      charge: Math.max(0, Number(m.charge ?? 0)),
      discountMinOrder:
        m.discountMinOrder !== undefined && Number.isFinite(Number(m.discountMinOrder))
          ? Math.max(0, Number(m.discountMinOrder))
          : 200,
      discountAmount:
        m.discountAmount !== undefined && Number.isFinite(Number(m.discountAmount))
          ? Math.max(0, Number(m.discountAmount))
          : 20,
      freeAboveMinOrder: Boolean(m.freeAboveMinOrder),
      isCustom: Boolean(m.isCustom),
      isActive: typeof m.isActive === 'boolean' ? m.isActive : true,
    }));
  return parsed.length > 0 ? parsed : DEFAULT_DELIVERY_MODES.map((m) => ({ ...m }));
}

export function buildDeliveryModesPayload(modes: DeliveryMode[]) {
  return {
    id: 'delivery_modes',
    is_open: true,
    shop_name: '__delivery_modes__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [{ modes }],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapPoliciesRow(row?: Record<string, unknown> | null): PoliciesConfig {
  const base: PoliciesConfig = {
    terms: { ...DEFAULT_POLICIES.terms },
    privacy: { ...DEFAULT_POLICIES.privacy },
    refund: { ...DEFAULT_POLICIES.refund },
    delivery: { ...DEFAULT_POLICIES.delivery },
  };
  if (!row) return base;
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return base;
  const meta = raw as Record<string, unknown>;
  const keys: PolicyKey[] = ['terms', 'privacy', 'refund', 'delivery'];
  for (const key of keys) {
    const doc = meta[key];
    if (!doc || typeof doc !== 'object') continue;
    const obj = doc as Record<string, unknown>;
    base[key] = {
      titleBn: String(obj.titleBn ?? base[key].titleBn),
      titleEn: String(obj.titleEn ?? base[key].titleEn),
      contentBn: String(obj.contentBn ?? base[key].contentBn),
      contentEn: String(obj.contentEn ?? base[key].contentEn),
      updatedAt: (obj.updatedAt as string | null) ?? (row.updated_at as string | null) ?? null,
    };
  }
  return base;
}

export function buildPoliciesPayload(policies: PoliciesConfig) {
  return {
    id: 'policies',
    is_open: true,
    shop_name: '__policies__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [policies],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapAreasRow(row?: Record<string, unknown> | null): AreasConfig {
  const base: AreasConfig = { areas: [], userAreaMap: {}, allowUnassignedDiscount: false };
  if (!row) return base;
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return base;
  const meta = raw as Record<string, unknown>;
  const rawAreas = Array.isArray(meta.areas) ? meta.areas : [];
  const areas: AreaZone[] = rawAreas
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a, idx) => ({
      id: String(a.id ?? `area_${idx}`),
      name: String(a.name ?? '').trim(),
      discountEnabled: Boolean(a.discountEnabled),
    }))
    .filter((a) => a.name.length > 0);
  const rawMap =
    meta.userAreaMap && typeof meta.userAreaMap === 'object'
      ? (meta.userAreaMap as Record<string, unknown>)
      : {};
  const userAreaMap: Record<string, string> = {};
  for (const [uid, aid] of Object.entries(rawMap)) {
    if (uid && typeof aid === 'string' && aid.trim()) {
      userAreaMap[uid] = aid.trim();
    }
  }
  return {
    areas,
    userAreaMap,
    allowUnassignedDiscount: Boolean(meta.allowUnassignedDiscount),
  };
}

export function buildAreasPayload(areasConfig: AreasConfig) {
  return {
    id: 'areas',
    is_open: true,
    shop_name: '__areas__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [areasConfig],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mergeAllSettingsRows(
  base: ShopSettings,
  rows: Array<Record<string, unknown>>
): ShopSettings {
  const shopRow = rows.find((r) => r.id === 'shop');
  const loyaltyRow = rows.find((r) => r.id === 'loyalty');
  const storeConfigRow = rows.find((r) => r.id === 'store_config');
  const deliveryModesRow = rows.find((r) => r.id === 'delivery_modes');
  const policiesRow = rows.find((r) => r.id === 'policies');
  const areasRow = rows.find((r) => r.id === 'areas');
  const reviewsConfigRow = rows.find((r) => r.id === 'reviews_config');
  const customerIntroRow = rows.find((r) => r.id === 'customer_intro');
  const couponsRow = rows.find((r) => r.id === 'coupons');
  const productCostsRow = rows.find((r) => r.id === 'product_costs');
  const adminOrderRow = rows.find((r) => r.id === 'admin_dashboard_order');

  let next = shopRow ? mapSettingsRow(shopRow) : { ...base };
  next = mergeLoyaltyMetaRow(next, loyaltyRow);
  next = mergeStoreConfigRow(next, storeConfigRow);
  if (deliveryModesRow) next.deliveryModes = mapDeliveryModesRow(deliveryModesRow);
  if (policiesRow) next.policies = mapPoliciesRow(policiesRow);
  if (areasRow) next.areasConfig = mapAreasRow(areasRow);
  if (couponsRow) {
    next.coupons = mapCouponsRow(couponsRow);
  } else if (Array.isArray(base.coupons)) {
    next.coupons = base.coupons;
  } else {
    next.coupons = [];
  }
  if (productCostsRow) {
    next.productCosts = mapProductCostsRow(productCostsRow);
  } else if (base.productCosts && typeof base.productCosts === 'object') {
    next.productCosts = base.productCosts;
  } else {
    next.productCosts = {};
  }
  if (adminOrderRow) {
    next.adminDashboardOrder = mapAdminDashboardOrderRow(adminOrderRow);
  } else if (Array.isArray(base.adminDashboardOrder)) {
    next.adminDashboardOrder = base.adminDashboardOrder;
  } else {
    next.adminDashboardOrder = [];
  }
  if (reviewsConfigRow && typeof reviewsConfigRow.is_open === 'boolean') {
    next.publicReviewsEnabled = reviewsConfigRow.is_open;
  } else if (typeof base.publicReviewsEnabled === 'boolean') {
    next.publicReviewsEnabled = base.publicReviewsEnabled;
  } else {
    next.publicReviewsEnabled = true;
  }
  if (customerIntroRow) {
    next.customerIntro = mapCustomerIntroRow(customerIntroRow);
  } else if (base.customerIntro) {
    next.customerIntro = base.customerIntro;
  } else {
    next.customerIntro = { ...DEFAULT_CUSTOMER_INTRO };
  }
  return next;
}

export function mapCombosRow(row?: Record<string, unknown> | null): ComboPackage[] {
  if (!row) return DEFAULT_COMBOS.map((c) => ({ ...c, items: [] }));
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return DEFAULT_COMBOS.map((c) => ({ ...c, items: [] }));
  const meta = raw as Record<string, unknown>;
  const list = Array.isArray(meta.combos) ? meta.combos : [];
  if (list.length === 0) return DEFAULT_COMBOS.map((c) => ({ ...c, items: [] }));

  const parsed: ComboPackage[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const slug =
      obj.slug === 'family' ||
      obj.slug === 'bachelor' ||
      obj.slug === 'discount' ||
      obj.slug === 'ready_to_cook'
        ? obj.slug
        : 'family';
    const rawItems = Array.isArray(obj.items) ? obj.items : [];
    const items = rawItems
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => ({
        productId: String(it.productId ?? ''),
        qty: Math.max(0.25, Number(it.qty ?? 1)),
      }))
      .filter((it) => it.productId.length > 0);
    const overrideVal =
      obj.overridePrice === null || obj.overridePrice === undefined || obj.overridePrice === ''
        ? null
        : Math.max(0, Number(obj.overridePrice));

    const discountMode = 'offer_price' as const;

    parsed.push({
      id: String(obj.id ?? `combo_${slug}`),
      slug,
      nameBn: String(obj.nameBn ?? ''),
      nameEn: String(obj.nameEn ?? ''),
      subtitleBn: String(obj.subtitleBn ?? ''),
      subtitleEn: String(obj.subtitleEn ?? ''),
      isVisible: typeof obj.isVisible === 'boolean' ? obj.isVisible : true,
      discountEnabled: Boolean(obj.discountEnabled),
      discountMode,
      overridePrice: overrideVal && Number.isFinite(overrideVal) && overrideVal > 0 ? overrideVal : null,
      items,
    });
  }

  const existingSlugs = new Set(parsed.map((c) => c.slug));
  for (const def of DEFAULT_COMBOS) {
    if (!existingSlugs.has(def.slug)) {
      parsed.push({ ...def, items: [] });
    }
  }
  return parsed;
}

export function buildCombosPayload(combos: ComboPackage[]) {
  return {
    id: 'combos',
    is_open: true,
    shop_name: '__combos__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [{ combos }],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapReferralSettingsRow(
  row?: Record<string, unknown> | null
): ReferralSettings {
  if (!row) return { ...DEFAULT_REFERRAL_SETTINGS };
  return {
    isEnabled:
      typeof row.is_enabled === 'boolean'
        ? row.is_enabled
        : DEFAULT_REFERRAL_SETTINGS.isEnabled,
    isVisibleToCustomers:
      typeof row.is_visible_to_customers === 'boolean'
        ? row.is_visible_to_customers
        : DEFAULT_REFERRAL_SETTINGS.isVisibleToCustomers,
    referrerPoints: Math.max(
      0,
      Math.floor(Number(row.referrer_points ?? DEFAULT_REFERRAL_SETTINGS.referrerPoints))
    ),
    refereeBonusEnabled:
      typeof row.referee_bonus_enabled === 'boolean'
        ? row.referee_bonus_enabled
        : DEFAULT_REFERRAL_SETTINGS.refereeBonusEnabled,
    refereePoints: Math.max(
      0,
      Math.floor(Number(row.referee_points ?? DEFAULT_REFERRAL_SETTINGS.refereePoints))
    ),
    minOrderAmount: Math.max(
      0,
      Number(row.min_order_amount ?? DEFAULT_REFERRAL_SETTINGS.minOrderAmount)
    ),
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapReferralRow(row: Record<string, unknown>): ReferralRecord {
  const rawStatus = String(row.status ?? 'pending');
  const status: ReferralStatus =
    rawStatus === 'rewarded'
      ? 'rewarded'
      : rawStatus === 'rejected'
      ? 'rejected'
      : 'pending';
  return {
    id: String(row.id ?? ''),
    referrerId: String(row.referrer_id ?? ''),
    refereeId: String(row.referee_id ?? ''),
    referralCode: String(row.referral_code ?? '').trim().toUpperCase(),
    referrerName: String(row.referrer_name ?? ''),
    referrerPhone: String(row.referrer_phone ?? ''),
    refereeName: String(row.referee_name ?? ''),
    refereePhone: String(row.referee_phone ?? ''),
    deviceId: String(row.device_id ?? ''),
    referrerDeviceId: String(row.referrer_device_id ?? ''),
    qualifyingOrderId: String(row.qualifying_order_id ?? ''),
    qualifyingOrderNumber: String(row.qualifying_order_number ?? ''),
    orderAmount: Math.max(0, Number(row.order_amount ?? 0)),
    referrerPointsAwarded: Math.max(0, Math.floor(Number(row.referrer_points_awarded ?? 0))),
    refereePointsAwarded: Math.max(0, Math.floor(Number(row.referee_points_awarded ?? 0))),
    status,
    rejectionReason: String(row.rejection_reason ?? ''),
    rewardedAt: (row.rewarded_at as string | null) ?? null,
    resolvedBy: (row.resolved_by as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapCouponsRow(row?: Record<string, unknown> | null): CouponCode[] {
  if (!row) return [];
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return [];
  const list = Array.isArray((raw as Record<string, unknown>).coupons)
    ? ((raw as Record<string, unknown>).coupons as unknown[])
    : [];
  return list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((c, idx) => ({
      id: String(c.id ?? `cpn_${idx}`),
      code: String(c.code ?? '').trim().toUpperCase(),
      type: c.type === 'percent' ? ('percent' as const) : ('fixed' as const),
      value: Math.max(0, Number(c.value ?? 0)),
      minOrder: Math.max(0, Number(c.minOrder ?? 0)),
      maxDiscount: Math.max(0, Number(c.maxDiscount ?? 0)),
      isActive: typeof c.isActive === 'boolean' ? c.isActive : true,
      expiresAt: c.expiresAt ? String(c.expiresAt) : null,
      note: String(c.note ?? ''),
    }))
    .filter((c) => c.code.length >= 2 && c.value > 0);
}

export function buildCouponsPayload(coupons: CouponCode[]) {
  return {
    id: 'coupons',
    is_open: true,
    shop_name: '__coupons__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [{ coupons }],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapProductCostsRow(row?: Record<string, unknown> | null): Record<string, number> {
  if (!row) return {};
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return {};
  const costsRaw = (raw as Record<string, unknown>).costs;
  if (!costsRaw || typeof costsRaw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [pid, val] of Object.entries(costsRaw as Record<string, unknown>)) {
    const num = Number(val);
    if (pid && Number.isFinite(num) && num >= 0) {
      out[pid] = num;
    }
  }
  return out;
}

export function buildProductCostsPayload(costs: Record<string, number>) {
  return {
    id: 'product_costs',
    is_open: true,
    shop_name: '__product_costs__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [{ costs }],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

export function mapAdminDashboardOrderRow(row?: Record<string, unknown> | null): string[] {
  if (!row) return [];
  const slots = Array.isArray(row.delivery_slots) ? row.delivery_slots : [];
  const raw = slots[0];
  if (!raw || typeof raw !== 'object') return [];
  const list = (raw as Record<string, unknown>).order;
  if (!Array.isArray(list)) return [];
  return list.map((x) => String(x)).filter((s) => s.trim().length > 0);
}

export function buildAdminDashboardOrderPayload(order: string[]) {
  return {
    id: 'admin_dashboard_order',
    is_open: true,
    shop_name: '__admin_dashboard_order__',
    phone: '',
    whatsapp: '',
    paid_delivery_charge: 0,
    free_delivery_min_order: 0,
    delivery_slots: [{ order }],
    price_step: 5,
    reminder_minutes: 10,
    updated_at: new Date().toISOString(),
  };
}

const VOICE_TAG_RE = /\n?\[\[VOICE_NOTE:(data:[^\]\s]+)\]\]/;
const GPS_TAG_RE = /\n?\[\[GPS:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\]\]/;

/** Embed voice data URL and/or GPS coordinates cleanly inside list_text as fallback when dedicated columns aren't migrated yet */
export function encodeQuickOrderListText(
  listText: string,
  voiceDataUrl?: string,
  lat?: number | null,
  lng?: number | null
): string {
  const parts: string[] = [];
  if (listText.trim()) parts.push(listText.trim());
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    parts.push(`[[GPS:${lat.toFixed(6)},${lng.toFixed(6)}]]`);
  }
  if (voiceDataUrl && voiceDataUrl.startsWith('data:')) {
    parts.push(`[[VOICE_NOTE:${voiceDataUrl}]]`);
  }
  return parts.join('\n');
}

export function mapQuickOrderRow(row: Record<string, unknown>): QuickOrderRequest {
  const rawStatus = String(row.status ?? 'pending');
  const status: QuickOrderStatus =
    rawStatus === 'reviewed' || rawStatus === 'confirmed' || rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';

  let listText = String(row.list_text ?? '');
  let voiceDataUrl = String(row.voice_data_url ?? '');
  let lat: number | null =
    typeof row.lat === 'number' && Number.isFinite(row.lat) ? row.lat : null;
  let lng: number | null =
    typeof row.lng === 'number' && Number.isFinite(row.lng) ? row.lng : null;

  const voiceMatch = listText.match(VOICE_TAG_RE);
  if (voiceMatch) {
    if (!voiceDataUrl) voiceDataUrl = voiceMatch[1];
    listText = listText.replace(VOICE_TAG_RE, '').trim();
  }

  const gpsMatch = listText.match(GPS_TAG_RE);
  if (gpsMatch) {
    if (lat === null || lng === null) {
      lat = parseFloat(gpsMatch[1]);
      lng = parseFloat(gpsMatch[2]);
    }
    listText = listText.replace(GPS_TAG_RE, '').trim();
  }

  return {
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    customerName: String(row.customer_name ?? 'কাস্টমার'),
    customerPhone: String(row.customer_phone ?? ''),
    addressText: String(row.address_text ?? ''),
    listText,
    imageDataUrl: String(row.image_data_url ?? ''),
    voiceDataUrl,
    lat,
    lng,
    preferredTime: String(row.preferred_time ?? ''),
    status,
    adminNote: String(row.admin_note ?? ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapAutoBasketRow(row: Record<string, unknown>): AutoBasket {
  const rawFreq = String(row.frequency ?? 'weekly');
  const frequency: AutoBasketFrequency =
    rawFreq === 'daily' || rawFreq === 'monthly' ? rawFreq : 'weekly';
  const rawItems = Array.isArray(row.items) ? row.items : [];
  const items: AutoBasketItem[] = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => ({
      productId: String(it.productId ?? ''),
      name: String(it.name ?? ''),
      unit: (it.unit as AutoBasketItem['unit']) ?? 'kg',
      qty: Math.max(0.25, Number(it.qty ?? 1)),
      prepNote: it.prepNote ? String(it.prepNote) : undefined,
    }))
    .filter((it) => it.productId.length > 0);
  return {
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    customerName: String(row.customer_name ?? 'কাস্টমার'),
    customerPhone: String(row.customer_phone ?? ''),
    title: String(row.title ?? 'অটো বাজার'),
    frequency,
    dayLabel: String(row.day_label ?? ''),
    preferredTime: String(row.preferred_time ?? ''),
    addressText: String(row.address_text ?? ''),
    items,
    isActive: typeof row.is_active === 'boolean' ? row.is_active : true,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}




