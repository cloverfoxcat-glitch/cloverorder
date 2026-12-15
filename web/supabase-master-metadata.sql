-- Companion table for aliases, barcode links, manufacturer names, and supplier-rule metadata.
-- Run once in the Supabase SQL editor to enable cross-device metadata sync.
create table if not exists public.pharmacy_master_metadata (
  product_id uuid primary key,
  room_key text not null,
  manufacturer text not null default '',
  aliases text[] not null default '{}',
  barcodes text[] not null default '{}',
  supplier_source text not null default '',
  supplier_rule_keyword text not null default '',
  fixed_supplier boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.pharmacy_master_metadata enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='pharmacy_master_metadata' and policyname='room members can manage pharmacy master metadata') then
    create policy "room members can manage pharmacy master metadata"
      on public.pharmacy_master_metadata for all using (true) with check (true);
  end if;
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='pharmacy_master_metadata') then
    alter publication supabase_realtime add table public.pharmacy_master_metadata;
  end if;
end $$;
