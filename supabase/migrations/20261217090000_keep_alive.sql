-- =====================================================================
-- ONE MART · Event Demo · keep_alive() กันโปรเจกต์ Free Plan ถูกพักเอง
-- =====================================================================
-- Supabase Free Plan พักโปรเจกต์เมื่อไม่มีการใช้งานเกิน 7 วัน
-- GitHub Actions (.github/workflows/keep-alive.yml) เรียกฟังก์ชันนี้ จันทร์/พฤหัส 09:00 น.
-- คืนค่า 1 เท่านั้น · ไม่อ่าน/เขียนตารางใด ๆ · anon เรียกได้เฉพาะฟังก์ชันนี้ (ตารางยังปิด anon ตามเดิม)

create or replace function public.keep_alive()
returns integer
language sql stable security invoker set search_path = '' as $$
  select 1;
$$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
