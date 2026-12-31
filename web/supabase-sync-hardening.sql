-- Run once in the existing project's Supabase SQL editor, then refresh both devices.
-- Existing rows are retained. No credentials, new tables, or RLS-policy changes.
-- Re-running is safe. Also covers DELETE requests from older web clients.
begin;

alter table public.pharmacy_master add column if not exists deleted_at timestamptz;
alter table public.pharmacy_orders add column if not exists deleted_at timestamptz;
alter table public.pharmacy_master alter column updated_at set default now();
alter table public.pharmacy_orders alter column updated_at set default now();

create or replace function public.cloverorder_stamp_sync_row()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  -- The server is authoritative even if a client sends a skewed timestamp.
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    -- An offline device cannot revive a deleted row by upserting its old copy.
    if old.deleted_at is not null then
      new.deleted_at := old.deleted_at;
    elsif new.deleted_at is not null then
      new.deleted_at := now();
    end if;
  elsif new.deleted_at is not null then
    new.deleted_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists cloverorder_sync_stamp on public.pharmacy_master;
create trigger cloverorder_sync_stamp before insert or update on public.pharmacy_master
for each row execute function public.cloverorder_stamp_sync_row();
drop trigger if exists cloverorder_sync_stamp on public.pharmacy_orders;
create trigger cloverorder_sync_stamp before insert or update on public.pharmacy_orders
for each row execute function public.cloverorder_stamp_sync_row();

-- Old tabs may still issue a physical DELETE. Convert it to a retained tombstone.
create or replace function public.cloverorder_soft_delete_order()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  update public.pharmacy_orders
     set deleted_at = coalesce(deleted_at, now())
   where id = old.id and room_key = old.room_key;
  return null;
end;
$$;

drop trigger if exists cloverorder_order_soft_delete on public.pharmacy_orders;
create trigger cloverorder_order_soft_delete before delete on public.pharmacy_orders
for each row execute function public.cloverorder_soft_delete_order();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'pharmacy_orders') then
      alter publication supabase_realtime add table public.pharmacy_orders;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'pharmacy_master') then
      alter publication supabase_realtime add table public.pharmacy_master;
    end if;
  end if;
end;
$$;

commit;
-- The app detects deleted_at support. Until this migration is applied it retains
-- the existing DELETE behavior, so deployment alone does not change the schema.

notify pgrst, 'reload schema';
