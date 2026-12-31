-- READ ONLY. Works even before deleted_at has been added.
-- 1) Compare rooms first: two windows using different room_key values are separate rooms.
select room_key,
  count(*) as all_rows,
  count(*) filter (where nullif(to_jsonb(o)->>'deleted_at', '') is not null) as deleted_rows,
  count(*) filter (where nullif(to_jsonb(o)->>'deleted_at', '') is null
    and coalesce(status, '') not like '장바구니 담기 완료%') as live_pending_rows,
  count(*) filter (where nullif(to_jsonb(o)->>'deleted_at', '') is null
    and coalesce(status, '') like '장바구니 담기 완료%') as live_completed_rows
from public.pharmacy_orders o
where work_date::text = '2026-12-30' and wholesaler = '청원양행'
group by room_key
order by room_key;

-- 2) Exact IDs, names, packs, quantities, and deletion state in the app's room.
-- Change 'clover' only if Settings shows a different saved sync code.
select o.id, o.room_key, o.work_date, o.drug_name, o.unit, o.qty, o.status,
  to_jsonb(o)->>'updated_at' as updated_at,
  to_jsonb(o)->>'deleted_at' as deleted_at,
  case when nullif(to_jsonb(o)->>'deleted_at', '') is not null then '삭제됨'
    when coalesce(o.status, '') like '장바구니 담기 완료%' then '완료'
    else '대기' end as server_state
from public.pharmacy_orders o
where o.room_key = 'clover' and o.work_date::text = '2026-12-30'
  and o.wholesaler = '청원양행'
order by server_state, o.drug_name, o.id;

-- The standard orders table has no saved line-price column: the UI's KRW 874,350
-- cannot be recomputed from qty alone. Match the IDs/names above and the pending count.
