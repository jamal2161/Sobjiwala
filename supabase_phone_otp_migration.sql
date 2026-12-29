-- ============================================================================
-- সবজিওয়ালা (Sobjiwala) — AmarSMAmarSMSS (amarsms.com) Phone OTP Migration SQL
-- Supabase Dashboard → SQL Editor → New Query → এই পুরো কোডটি পেস্ট করে Run করুন
-- (আপনার আগের কোনো ডাটা মুছবে না!)
-- ============================================================================

-- 1. Create public.phone_otps table (stores SHA-256 salted OTP hashes ONLY)
create table if not exists public.phone_otps (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  purpose text not null check (purpose in ('signup', 'reset')),
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0 and attempts <= 10),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  ip_address text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_phone_otps_lookup
  on public.phone_otps (phone, purpose, created_at desc);

create index if not exists idx_phone_otps_ip_rate
  on public.phone_otps (ip_address, created_at desc);

create index if not exists idx_phone_otps_expires
  on public.phone_otps (expires_at);

-- 2. Strict Row Level Security (RLS)
--    ZERO policies for anon/authenticated: ONLY server-side Supabase Edge Function
--    (using service_role key) can read, insert, or update OTP records.
alter table public.phone_otps enable row level security;

revoke all on table public.phone_otps from anon, authenticated;
grant select, insert, update, delete on table public.phone_otps to service_role;

-- 3. Optional helper function to purge expired OTP rows (safe for service_role)
create or replace function public.cleanup_expired_phone_otps()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.phone_otps
  where expires_at < now() - interval '1 hour'
     or (consumed_at is not null and consumed_at < now() - interval '1 hour');
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke execute on function public.cleanup_expired_phone_otps() from public, anon, authenticated;
grant execute on function public.cleanup_expired_phone_otps() to service_role;
