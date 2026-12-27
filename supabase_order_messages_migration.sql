-- ============================================================================
-- সবজিওয়ালা (Sobjiwala) — Order-Scoped Customer ↔ Rider Chat Migration SQL
-- Supabase Dashboard → SQL Editor → New Query → এই পুরো কোডটি পেস্ট করে Run করুন
-- (আপনার আগের কোনো সবজি, কাস্টমার, রাইডার বা অর্ডারের ডাটা মুছবে না!)
-- ============================================================================

-- 1. Create public.order_messages table (strictly linked to public.orders.id)
create table if not exists public.order_messages (
  id text primary key default gen_random_uuid()::text,
  order_id text not null references public.orders(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer', 'rider')),
  sender_name text not null default '' check (char_length(sender_name) <= 100),
  message text not null check (char_length(btrim(message)) >= 1 and char_length(message) <= 600),
  created_at timestamptz not null default now()
);

create index if not exists idx_order_messages_order_created
  on public.order_messages (order_id, created_at asc);

create index if not exists idx_order_messages_sender_created
  on public.order_messages (sender_id, created_at desc);

-- 2. Trigger to strictly validate sender identity, role & active assigned order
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

  select id, user_id, rider_id, status
    into o
  from public.orders
  where id = new.order_id;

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

  new.message := btrim(new.message);
  if char_length(new.message) < 1 then
    raise exception 'Message cannot be empty';
  end if;

  new.sender_name := left(coalesce(btrim(new.sender_name), ''), 100);
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists trg_validate_order_message_insert on public.order_messages;
create trigger trg_validate_order_message_insert
  before insert on public.order_messages
  for each row execute procedure public.validate_order_message_insert();

-- 3. Enable strict Row Level Security (RLS)
alter table public.order_messages enable row level security;

-- SELECT policy:
--   • Admin can read for support/audit.
--   • Currently assigned Rider can read ONLY while order is active ('accepted' / 'on_the_way').
--     If the order is delivered/cancelled OR rider is changed, the old rider loses access immediately.
--   • Customer can read ONLY their own order's messages when a rider is assigned.
drop policy if exists "order_messages_select_participants" on public.order_messages;
create policy "order_messages_select_participants" on public.order_messages
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and (
          (o.rider_id = auth.uid() and o.status in ('accepted', 'on_the_way'))
          or (o.user_id = auth.uid())
        )
    )
  );

-- INSERT policy:
--   • Strictly active orders ('accepted' / 'on_the_way') with an assigned rider.
--   • Only that order's Customer (sender_role = 'customer') or currently assigned Rider (sender_role = 'rider').
drop policy if exists "order_messages_insert_active" on public.order_messages;
create policy "order_messages_insert_active" on public.order_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and o.status in ('accepted', 'on_the_way')
        and (
          (o.user_id = auth.uid() and order_messages.sender_role = 'customer')
          or (o.rider_id = auth.uid() and order_messages.sender_role = 'rider')
        )
    )
  );

-- Immutable chat history: no UPDATE for customers/riders; only Admin can delete if needed
drop policy if exists "order_messages_delete_admin" on public.order_messages;
create policy "order_messages_delete_admin" on public.order_messages
  for delete to authenticated
  using (public.is_admin());

-- 4. Explicit grants (RLS strictly enforces row-level access)
grant usage on schema public to authenticated, service_role;
grant select, insert, delete on table public.order_messages to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, anon, service_role;

-- 5. Enable Supabase Realtime on order_messages for instant delivery
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'order_messages'
  ) then
    alter publication supabase_realtime add table public.order_messages;
  end if;
end $$;
