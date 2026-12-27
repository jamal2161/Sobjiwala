-- ============================================================================
-- সবজিওয়ালা (Sobjiwala) — Central Alarm & Sound Settings Migration SQL
-- Supabase Dashboard → SQL Editor → New Query → এই পুরো কোডটি পেস্ট করে Run করুন
-- (কোনো কাস্টম অডিও ফাইল আপলোড নয় — শুধু ৬টি বিল্ট-ইন Web Audio টোনের সেটিংস)
-- ============================================================================

-- 1. Create public.app_alarm_settings table (Single Source of Truth)
create table if not exists public.app_alarm_settings (
  id text primary key default 'default' check (id = 'default'),

  -- Rider App Alarm Configuration
  rider_alarm_enabled boolean not null default true,
  rider_alarm_tone_id text not null default 'garden_chime' check (
    rider_alarm_tone_id in (
      'garden_chime',
      'morning_marimba',
      'bazaar_bell',
      'soft_arp',
      'market_pulse',
      'gentle_gong'
    )
  ),
  rider_alarm_loop boolean not null default true,
  rider_alarm_volume numeric(3, 2) not null default 0.85 check (
    rider_alarm_volume >= 0.10 and rider_alarm_volume <= 1.00
  ),

  -- Shop / Admin Panel Alarm Configuration
  shop_alarm_enabled boolean not null default true,
  shop_alarm_tone_id text not null default 'bazaar_bell' check (
    shop_alarm_tone_id in (
      'garden_chime',
      'morning_marimba',
      'bazaar_bell',
      'soft_arp',
      'market_pulse',
      'gentle_gong'
    )
  ),
  shop_alarm_loop boolean not null default true,
  shop_alarm_volume numeric(3, 2) not null default 0.85 check (
    shop_alarm_volume >= 0.10 and shop_alarm_volume <= 1.00
  ),

  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 2. Seed single default row (idempotent — safe to re-run)
insert into public.app_alarm_settings (
  id,
  rider_alarm_enabled,
  rider_alarm_tone_id,
  rider_alarm_loop,
  rider_alarm_volume,
  shop_alarm_enabled,
  shop_alarm_tone_id,
  shop_alarm_loop,
  shop_alarm_volume
) values (
  'default',
  true,
  'garden_chime',
  true,
  0.85,
  true,
  'bazaar_bell',
  true,
  0.85
)
on conflict (id) do nothing;

-- 3. Trigger to keep updated_at & updated_by accurate and block non-admin edits
create or replace function public.protect_app_alarm_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Permission denied: only admin can change alarm settings';
  end if;
  new.id := 'default';
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists trg_protect_app_alarm_settings on public.app_alarm_settings;
create trigger trg_protect_app_alarm_settings
  before insert or update on public.app_alarm_settings
  for each row execute procedure public.protect_app_alarm_settings();

-- 4. Enable strict Row Level Security (RLS)
alter table public.app_alarm_settings enable row level security;

-- SELECT: Authenticated users (Admin & Rider apps) can read alarm configuration
drop policy if exists "app_alarm_settings_select_authenticated" on public.app_alarm_settings;
create policy "app_alarm_settings_select_authenticated" on public.app_alarm_settings
  for select to authenticated
  using (true);

-- INSERT / UPDATE / DELETE: Admin ONLY
drop policy if exists "app_alarm_settings_insert_admin" on public.app_alarm_settings;
create policy "app_alarm_settings_insert_admin" on public.app_alarm_settings
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "app_alarm_settings_update_admin" on public.app_alarm_settings;
create policy "app_alarm_settings_update_admin" on public.app_alarm_settings
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "app_alarm_settings_delete_admin" on public.app_alarm_settings;
create policy "app_alarm_settings_delete_admin" on public.app_alarm_settings
  for delete to authenticated
  using (public.is_admin());

-- 5. Explicit grants (RLS strictly enforces who can mutate)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on table public.app_alarm_settings to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, anon, service_role;

-- 6. Enable Supabase Realtime so Admin changes apply instantaneously everywhere
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'app_alarm_settings'
  ) then
    alter publication supabase_realtime add table public.app_alarm_settings;
  end if;
end $$;
