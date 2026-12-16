-- Shared supplier fallback priority, scoped to the pharmacy sync room.
create table if not exists public.pharmacy_settings (
  room_key text primary key,
  supplier_priority text[] not null default array['신덕','티제이팜','백제약품','청원양행','지오팜']::text[],
  updated_at timestamptz not null default now()
);

alter table public.pharmacy_settings enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='pharmacy_settings' and policyname='room members can manage pharmacy settings') then
    create policy "room members can manage pharmacy settings"
      on public.pharmacy_settings for all using (true) with check (true);
  end if;
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='pharmacy_settings') then
    alter publication supabase_realtime add table public.pharmacy_settings;
  end if;
end $$;
