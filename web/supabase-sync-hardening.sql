-- Run once in the existing project's Supabase SQL editor, then refresh both devices.
-- Existing rows are retained. No credentials, new tables, or RLS-policy changes.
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

commit;
-- The app detects deleted_at support. Until this migration is applied it retains
-- the existing DELETE behavior, so deployment alone does not change the schema.

notify pgrst, 'reload schema';
