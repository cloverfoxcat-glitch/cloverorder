-- Read only. Safe before or after the migration; references no optional column directly.
with targets(table_name) as (
  values ('pharmacy_master'), ('pharmacy_orders')
)
select table_name,
  exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = targets.table_name
      and c.column_name = 'deleted_at' and c.data_type = 'timestamp with time zone'
  ) as has_deleted_at,
  (select c.column_default from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = targets.table_name
      and c.column_name = 'updated_at') as updated_at_default,
  exists (
    select 1 from pg_trigger t
    join pg_class r on r.oid = t.tgrelid
    join pg_namespace n on n.oid = r.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public' and r.relname = targets.table_name
      and t.tgname = 'cloverorder_sync_stamp' and not t.tgisinternal
      and t.tgenabled in ('O', 'A') and p.proname = 'cloverorder_stamp_sync_row'
  ) as stamp_trigger_enabled,
  exists (select 1 from pg_publication_tables pt
    where pt.pubname = 'supabase_realtime' and pt.schemaname = 'public'
      and pt.tablename = targets.table_name) as realtime_published,
  case when table_name = 'pharmacy_orders' then exists (
    select 1 from pg_trigger t
    where t.tgrelid = to_regclass('public.pharmacy_orders')
      and t.tgname = 'cloverorder_order_soft_delete' and not t.tgisinternal
      and t.tgenabled in ('O', 'A')
  ) else null end as legacy_delete_guard_enabled
from targets;

-- Check the installed function bodies as well as the trigger names.
select p.proname, pg_get_functiondef(p.oid) as installed_definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('cloverorder_stamp_sync_row', 'cloverorder_soft_delete_order');

-- Existing December 30 Chungone rows: inspect IDs and deletion state, do not delete by date/name.
-- Replace 'clover' only if the app uses a different sync room.
select o.id, o.work_date, o.drug_name, o.unit, o.qty, o.status,
       to_jsonb(o)->>'updated_at' as updated_at,
       to_jsonb(o)->>'deleted_at' as deleted_at
from public.pharmacy_orders o
where o.room_key = 'clover' and o.work_date::text = '2026-12-30'
  and o.wholesaler = '청원양행'
order by o.drug_name, o.id;
