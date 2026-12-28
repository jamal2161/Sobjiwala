-- ============================================================================
-- সবজিওয়ালা (Sobjiwala) — কুইক লিস্ট অর্ডার (Quick Orders) ও অটো বাজার (Auto Baskets)
-- Supabase Dashboard → SQL Editor → New Query → পেস্ট করে Run করুন
-- (দ্রষ্টব্য: কুপন, ক্রয়মূল্য ও লাভের রিপোর্ট, পাইকারি লিস্ট, প্রিয় পণ্য, রি-অর্ডার ও কাটার নোট
--  এই মাইগ্রেশন ছাড়াই সরাসরি কাজ করবে। শুধুমাত্র ক্রস-ডিভাইস কুইক লিস্ট ও অটো বাজারের জন্য এটি Run করুন।)
-- ============================================================================

-- 1. Quick List Orders (লিস্টের ছবি / ভয়েস / টেক্সট দিয়ে অর্ডার)
create table if not exists public.quick_orders (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null default 'কাস্টমার',
  customer_phone text not null default '',
  address_text text not null default '',
  list_text text not null default '',
  image_data_url text not null default '',
  voice_data_url text not null default '',
  lat double precision,
  lng double precision,
  preferred_time text not null default '',
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'confirmed', 'cancelled')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.quick_orders add column if not exists voice_data_url text not null default '';
alter table public.quick_orders add column if not exists lat double precision;
alter table public.quick_orders add column if not exists lng double precision;

alter table public.quick_orders enable row level security;

drop policy if exists "quick_orders_select_own_or_admin" on public.quick_orders;
create policy "quick_orders_select_own_or_admin" on public.quick_orders
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "quick_orders_insert_own" on public.quick_orders;
create policy "quick_orders_insert_own" on public.quick_orders
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists "quick_orders_update_admin" on public.quick_orders;
create policy "quick_orders_update_admin" on public.quick_orders
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "quick_orders_delete_own_or_admin" on public.quick_orders;
create policy "quick_orders_delete_own_or_admin" on public.quick_orders
  for delete to authenticated
  using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

grant select, insert, update, delete on table public.quick_orders to authenticated, service_role;

-- 2. Weekly / Monthly Auto Baskets (সাপ্তাহিক ও মাসিক অটো বাজার)
create table if not exists public.auto_baskets (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null default 'কাস্টমার',
  customer_phone text not null default '',
  title text not null default 'সাপ্তাহিক বাজার',
  frequency text not null default 'weekly' check (frequency in ('daily', 'weekly', 'monthly')),
  day_label text not null default '',
  preferred_time text not null default '',
  address_text text not null default '',
  items jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.auto_baskets enable row level security;

drop policy if exists "auto_baskets_select_own_or_admin" on public.auto_baskets;
create policy "auto_baskets_select_own_or_admin" on public.auto_baskets
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "auto_baskets_insert_own" on public.auto_baskets;
create policy "auto_baskets_insert_own" on public.auto_baskets
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "auto_baskets_update_own_or_admin" on public.auto_baskets;
create policy "auto_baskets_update_own_or_admin" on public.auto_baskets
  for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "auto_baskets_delete_own_or_admin" on public.auto_baskets;
create policy "auto_baskets_delete_own_or_admin" on public.auto_baskets
  for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

grant select, insert, update, delete on table public.auto_baskets to authenticated, service_role;

-- 3. Realtime
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'quick_orders'
  ) then
    alter publication supabase_realtime add table public.quick_orders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'auto_baskets'
  ) then
    alter publication supabase_realtime add table public.auto_baskets;
  end if;
end $$;
