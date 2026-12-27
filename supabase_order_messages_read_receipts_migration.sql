-- ============================================================================
-- সবজিওয়ালা (Sobjiwala) — Order Chat Missed Call & Read Receipt (Seen) Migration
-- Supabase Dashboard → SQL Editor → New Query → এই পুরো কোডটি পেস্ট করে Run করুন
-- (আপনার আগের কোনো মেসেজ, অর্ডার, কাস্টমার বা রাইডারের ডাটা মুছবে না!)
-- ============================================================================

-- 1. Add message_type, read_at, and read_by columns to public.order_messages
alter table public.order_messages
  add column if not exists message_type text not null default 'text';

alter table public.order_messages
  add column if not exists read_at timestamptz;

alter table public.order_messages
  add column if not exists read_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'order_messages_message_type_check'
  ) then
    alter table public.order_messages
      add constraint order_messages_message_type_check
      check (message_type in ('text', 'missed_call'));
  end if;
end $$;

create index if not exists idx_order_messages_unread
  on public.order_messages (order_id, sender_id)
  where read_at is null;

-- 2. Harden INSERT trigger: validate message_type and force read_at/read_by to null on insert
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

  new.message_type := case
    when new.message_type = 'missed_call' then 'missed_call'
    else 'text'
  end;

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

-- 3. Strict BEFORE UPDATE trigger: ONLY the recipient can mark a message as read once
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

  -- Prevent tampering with message content, type, or identity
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

  -- Sender cannot mark their own message as seen
  if auth.uid() = old.sender_id then
    raise exception 'Permission denied: sender cannot mark own message as read';
  end if;

  -- Ensure caller is the valid counterpart on an active assigned order
  select id, user_id, rider_id, status
    into o
  from public.orders
  where id = old.order_id;

  if not found or o.rider_id is null or o.status not in ('accepted', 'on_the_way') then
    raise exception 'Permission denied: order chat is not active';
  end if;

  if auth.uid() <> o.user_id and auth.uid() <> o.rider_id then
    raise exception 'Permission denied: only order participants can mark messages as read';
  end if;

  -- Keep original read timestamp once marked read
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

-- 4. RLS UPDATE policy strictly allowing only the recipient to mark active order messages as read
drop policy if exists "order_messages_mark_read_recipient" on public.order_messages;
create policy "order_messages_mark_read_recipient" on public.order_messages
  for update to authenticated
  using (
    sender_id <> auth.uid()
    and exists (
      select 1
      from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and o.status in ('accepted', 'on_the_way')
        and (o.user_id = auth.uid() or o.rider_id = auth.uid())
    )
  )
  with check (
    sender_id <> auth.uid()
    and exists (
      select 1
      from public.orders o
      where o.id = order_messages.order_id
        and o.rider_id is not null
        and o.status in ('accepted', 'on_the_way')
        and (o.user_id = auth.uid() or o.rider_id = auth.uid())
    )
  );

grant update (read_at, read_by) on table public.order_messages to authenticated;
grant update on table public.order_messages to service_role;

-- 5. Ensure Realtime sends full row updates for instant seen receipts
alter table public.order_messages replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'order_messages'
  ) then
    alter publication supabase_realtime add table public.order_messages;
  end if;
end $$;
