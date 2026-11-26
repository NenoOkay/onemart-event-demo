-- =====================================================================
-- ONE MART · Sales Demo · Migration ชุด 2 — วงจรฝากขาย (ส่วน I · SD-06 เฟส 1)
-- ส่งของ → ร้านตรวจรับ → สต๊อก/นับ → ปิดยอดรอบ → ร้านแจ้งนำส่ง → บัญชียืนยันเงินรับจริง
-- อ้างอิง DD 101026 กลุ่ม E/F: round · round_store · shipment · shipment_line · stock_count · stock_count_line
--                              retail_sales · retail_sales_line · store_receivable · store_payment
--
-- ส่วนต่างจาก DD (SD-07):
--   1. round.pilot_id NULL ได้ ไม่มี FK (Event ไม่มีตาราง pilot/parameter_set) · round_days อยู่ใน system_setting
--   2. retail_sales.close_count_id NULL ได้เมื่อ method = 'pos' · เพิ่ม period_start / period_end
--   3. retail_sales_line.qty_sold เป็นคอลัมน์ปกติ · qty_opening/received/closing/damaged_lost NULL ได้เมื่อ method = 'pos'
--      (หนึ่งบรรทัดต่อ SKU × ราคา เพื่อให้ยอดตรงกับบิล POS ทุกสตางค์)
--   4. stock_count_line เพิ่ม qty_units_book (ยอดตามระบบตอนนับ) + adjust_reason
--   5. route · actual_actor ในตารางธุรกรรม (ตาม EV-09 ④)
--   6. เขียนผ่าน RPC (security definer) ที่ตรวจบทบาทในฐานข้อมูลเท่านั้น — ไม่มี policy INSERT/UPDATE ให้ผู้ใช้ตรง
-- กติกา: ของเสีย/สูญหายหลังรับมอบ → ร้านรับผิดชอบตามราคาส่ง (PL2-06) · หมดอายุ → บันทึกสต๊อก ยังไม่ตั้งหนี้ (รอ N-01)
-- =====================================================================

insert into public.system_setting (key, value) values ('round_days', '15'::jsonb)   -- PL2-01 (ยืนยันแล้ว)
on conflict (key) do nothing;

create or replace function app.today_bkk() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Bangkok')::date $$;

create or replace function app.round_days() returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce((select (value #>> '{}')::int from public.system_setting where key = 'round_days'), 15);
end $$;

-- Transaction: ห้ามลบ (แก้สถานะได้ผ่าน RPC · ค่าเดิมเก็บใน audit_log)
create or replace function app.tg_no_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'ตาราง % ห้ามลบ — ยกเลิกด้วยสถานะหรือรายการกลับ', tg_table_name;
end $$;

-- ---------------------------------------------------------------------
-- E · รอบ
-- ---------------------------------------------------------------------
create table public.round (
  id                 uuid primary key default gen_random_uuid(),
  pilot_id           uuid,                                  -- SD-07 ①
  team_id            uuid not null references public.team (id),
  round_no           int not null check (round_no > 0),
  start_date         date not null,
  planned_close_date date not null,
  status             text not null default 'open' check (status in ('planned', 'open', 'counting', 'closed', 'locked')),
  created_at         timestamptz not null default now(),
  created_by         uuid not null default app.my_user_id() references public.app_user (id),
  actor_type         public.actor_type not null default 'human',
  approved_by        uuid references public.app_user (id),
  approved_at        timestamptz,
  reason             text,
  reverses_id        uuid references public.round (id),
  is_test            boolean not null default false,
  unique (team_id, round_no),
  check (planned_close_date >= start_date)
);

create table public.round_store (
  id             uuid primary key default gen_random_uuid(),
  round_id       uuid not null references public.round (id),
  store_id       uuid not null references public.store (id),
  product_set_id uuid,                                      -- FK product_set เมื่อมีโมดูลเซต
  ordered_at     date,
  shipped_at     date,
  received_at    date,
  closed_at      date,
  paid_at        date,
  is_reorder     boolean not null default false,
  status         text not null default 'selecting'
                 check (status in ('selecting', 'ordered', 'shipped', 'received', 'counting', 'closed', 'paid')),
  route          text not null default 'p1_to_onemart' check (route in ('p1_to_onemart')),
  actual_actor   uuid references public.app_user (id),
  created_at     timestamptz not null default now(),
  created_by     uuid not null default app.my_user_id() references public.app_user (id),
  actor_type     public.actor_type not null default 'human',
  approved_by    uuid references public.app_user (id),
  approved_at    timestamptz,
  reason         text,
  reverses_id    uuid references public.round_store (id),
  is_test        boolean not null default false,
  unique (round_id, store_id)
);

alter table public.stock_movement
  add constraint stock_movement_round_store_fk foreign key (round_store_id) references public.round_store (id);

-- ---------------------------------------------------------------------
-- E · การส่ง
-- ---------------------------------------------------------------------
create table public.shipment (
  id                      uuid primary key default gen_random_uuid(),
  round_store_id          uuid not null references public.round_store (id),
  purchase_order_id       uuid,                             -- FK purchase_order เมื่อมีโมดูลจัดซื้อ
  shipment_type           text not null check (shipment_type in ('initial', 'refill', 'return_to_p1')),
  delivered_at            timestamptz,
  received_by_owner_at    timestamptz,
  signature_attachment_id uuid,                             -- FK attachment เมื่อมีโมดูลแนบไฟล์
  wholesale_value_total   numeric(12, 2) not null default 0,
  status                  text not null default 'planned'
                          check (status in ('planned', 'delivered', 'received', 'partially_received', 'rejected')),
  route                   text not null default 'p1_to_onemart' check (route in ('p1_to_onemart')),
  actual_actor            uuid references public.app_user (id),
  created_at              timestamptz not null default now(),
  created_by              uuid not null default app.my_user_id() references public.app_user (id),
  actor_type              public.actor_type not null default 'human',
  approved_by             uuid references public.app_user (id),
  approved_at             timestamptz,
  reason                  text,
  reverses_id             uuid references public.shipment (id),
  is_test                 boolean not null default false,
  check (approved_by is null or approved_by <> created_by)
);

create table public.shipment_line (
  id                 uuid primary key default gen_random_uuid(),
  shipment_id        uuid not null references public.shipment (id),
  sku_id             uuid not null references public.sku (id),
  qty_units_shipped  int not null check (qty_units_shipped > 0),
  qty_units_received int not null default 0 check (qty_units_received >= 0),
  qty_units_rejected int not null default 0 check (qty_units_rejected >= 0),
  expiry_date        date,
  lot_no             text,
  wholesale_price_id uuid not null references public.wholesale_price (id),
  unit_cost          numeric(12, 4) not null check (unit_cost >= 0),
  created_at         timestamptz not null default now(),
  created_by         uuid not null default app.my_user_id() references public.app_user (id),
  updated_at         timestamptz,
  updated_by         uuid references public.app_user (id),
  is_test            boolean not null default false,
  check (qty_units_received + qty_units_rejected <= qty_units_shipped)
);

-- ---------------------------------------------------------------------
-- E · นับสต๊อก
-- ---------------------------------------------------------------------
create table public.stock_count (
  id                 uuid primary key default gen_random_uuid(),
  round_store_id     uuid not null references public.round_store (id),
  count_type         text not null check (count_type in ('daily', 'close', 'audit', 'exit')),
  counted_at         timestamptz not null,
  counted_by         uuid not null references public.app_user (id),
  owner_confirmed_by uuid references public.app_user (id),
  owner_confirmed_at timestamptz,
  audited_by         uuid references public.app_user (id),
  gps_lat            numeric(9, 6),
  gps_lng            numeric(9, 6),
  status             text not null default 'draft'
                     check (status in ('draft', 'submitted', 'owner_confirmed', 'audited', 'disputed')),
  route              text not null default 'p1_to_onemart' check (route in ('p1_to_onemart')),
  actual_actor       uuid references public.app_user (id),
  created_at         timestamptz not null default now(),
  created_by         uuid not null default app.my_user_id() references public.app_user (id),
  actor_type         public.actor_type not null default 'human',
  approved_by        uuid references public.app_user (id),
  approved_at        timestamptz,
  reason             text,
  reverses_id        uuid references public.stock_count (id),
  is_test            boolean not null default false,
  check (count_type <> 'close' or status in ('draft', 'submitted') or owner_confirmed_by is not null)
);

create table public.stock_count_line (
  id                uuid primary key default gen_random_uuid(),
  stock_count_id    uuid not null references public.stock_count (id),
  sku_id            uuid not null references public.sku (id),
  qty_units_book    int not null,                          -- SD-07 ④ ยอดตามระบบตอนนับ
  qty_units_on_hand int not null check (qty_units_on_hand >= 0),
  qty_units_damaged int not null default 0 check (qty_units_damaged >= 0),
  qty_units_lost    int not null default 0 check (qty_units_lost >= 0),
  qty_units_expired int not null default 0 check (qty_units_expired >= 0),
  adjust_reason     text,
  created_at        timestamptz not null default now(),
  created_by        uuid not null default app.my_user_id() references public.app_user (id),
  updated_at        timestamptz,
  updated_by        uuid references public.app_user (id),
  is_test           boolean not null default false,
  unique (stock_count_id, sku_id)
);

-- ---------------------------------------------------------------------
-- E · ยอดขายปลีกต่อรอบ (ปิดยอด)
-- ---------------------------------------------------------------------
create table public.retail_sales (
  id                  uuid primary key default gen_random_uuid(),
  round_store_id      uuid not null unique references public.round_store (id),
  close_count_id      uuid references public.stock_count (id),
  method              text not null default 'stock_count' check (method in ('stock_count', 'pos')),
  period_start        timestamptz,                         -- SD-07 ②
  period_end          timestamptz,
  retail_total        numeric(12, 2) not null,
  wholesale_total     numeric(12, 2) not null,
  cost_total          numeric(12, 2) not null,
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  assisted_entry      boolean not null default false,
  status              text not null default 'closed' check (status in ('closed', 'reversed')),
  route               text not null default 'p1_to_onemart' check (route in ('p1_to_onemart')),
  actual_actor        uuid references public.app_user (id),
  created_at          timestamptz not null default now(),
  created_by          uuid not null default app.my_user_id() references public.app_user (id),
  actor_type          public.actor_type not null default 'human',
  approved_by         uuid references public.app_user (id),
  approved_at         timestamptz,
  reason              text,
  reverses_id         uuid references public.retail_sales (id),
  is_test             boolean not null default false,
  check (method = 'pos' or close_count_id is not null),
  check (method <> 'pos' or (period_start is not null and period_end is not null and period_end > period_start)),
  check (approved_by is null or approved_by <> created_by)
);

create table public.retail_sales_line (
  id                    uuid primary key default gen_random_uuid(),
  retail_sales_id       uuid not null references public.retail_sales (id),
  sku_id                uuid not null references public.sku (id),
  qty_opening           int,                               -- SD-07 ③ NULL เมื่อ method = pos
  qty_received          int,
  qty_closing           int,
  qty_damaged_lost      int,
  qty_sold              int not null check (qty_sold >= 0),
  retail_price_per_unit numeric(12, 2) not null,
  wholesale_per_unit    numeric(12, 4) not null,
  cost_per_unit         numeric(12, 4) not null,
  retail_value          numeric(12, 2) generated always as (qty_sold * retail_price_per_unit) stored,
  wholesale_value       numeric(12, 2) generated always as (round(qty_sold * wholesale_per_unit, 2)) stored,
  cost_value            numeric(12, 2) generated always as (round(qty_sold * cost_per_unit, 2)) stored,
  created_at            timestamptz not null default now(),
  created_by            uuid not null default app.my_user_id() references public.app_user (id),
  updated_at            timestamptz,
  updated_by            uuid references public.app_user (id),
  is_test               boolean not null default false
);

-- ---------------------------------------------------------------------
-- F · ลูกหนี้ร้าน (ร้านค้าง P1 · Ledger) และการนำส่งเงิน
-- ---------------------------------------------------------------------
create table public.store_receivable (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.store (id),
  round_store_id uuid references public.round_store (id),
  entry_type     text not null check (entry_type in ('sold_wholesale_due', 'damage_loss_due', 'payment', 'reversal')),
  amount         numeric(12, 2) not null check (amount <> 0),   -- + ร้านต้องชำระ / − ชำระแล้ว
  source_table   text not null,
  source_id      uuid not null,
  route          text not null default 'p1_to_onemart' check (route in ('p1_to_onemart')),
  actual_actor   uuid references public.app_user (id),
  created_at     timestamptz not null default now(),
  created_by     uuid not null default app.my_user_id() references public.app_user (id),
  actor_type     public.actor_type not null default 'human',
  reason         text,
  reverses_id    uuid references public.store_receivable (id),
  is_test        boolean not null default false,
  check (reverses_id is null or reason is not null),
  check ((entry_type in ('sold_wholesale_due', 'damage_loss_due') and amount > 0)
      or (entry_type = 'payment' and amount < 0)
      or entry_type = 'reversal')
);

create table public.store_payment (
  id                      uuid primary key default gen_random_uuid(),
  store_id                uuid not null references public.store (id),
  round_store_id          uuid not null references public.round_store (id),
  amount                  numeric(12, 2) not null check (amount > 0),
  paid_at                 timestamptz not null,
  method                  text not null check (method in ('promptpay', 'transfer', 'cash')),
  evidence_attachment_id  uuid,                             -- FK attachment เมื่อมีโมดูลแนบไฟล์
  confirmed_by_accounting uuid references public.app_user (id),
  status                  text not null default 'submitted' check (status in ('submitted', 'confirmed', 'rejected')),
  route                   text not null default 'p1_to_onemart' check (route in ('p1_to_onemart')),
  actual_actor            uuid references public.app_user (id),
  created_at              timestamptz not null default now(),
  created_by              uuid not null default app.my_user_id() references public.app_user (id),
  actor_type              public.actor_type not null default 'human',
  approved_by             uuid references public.app_user (id),
  approved_at             timestamptz,
  reason                  text,
  reverses_id             uuid references public.store_payment (id),
  is_test                 boolean not null default false,
  check (approved_by is null or approved_by <> created_by),
  check (confirmed_by_accounting is null or confirmed_by_accounting <> created_by),
  check (status <> 'rejected' or reason is not null)
);

-- ---------------------------------------------------------------------
-- Index
-- ---------------------------------------------------------------------
create index on public.round (team_id, status);
create index on public.round_store (store_id, status);
create index on public.shipment (round_store_id);
create index on public.shipment (status);
create index on public.shipment_line (shipment_id);
create index on public.stock_count (round_store_id);
create index on public.stock_count_line (stock_count_id);
create index on public.retail_sales_line (retail_sales_id);
create index on public.store_receivable (round_store_id);
create index on public.store_receivable (store_id);
create index on public.store_payment (round_store_id);
create index on public.store_payment (status);
create index on public.stock_movement (round_store_id);

-- ---------------------------------------------------------------------
-- Trigger
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['round', 'round_store', 'shipment', 'shipment_line', 'stock_count', 'stock_count_line',
                           'retail_sales', 'retail_sales_line', 'store_receivable', 'store_payment'] loop
    execute format('create trigger a_force_is_test before insert on public.%I for each row execute function app.tg_force_is_test()', t);
  end loop;
  -- Transaction: แก้สถานะได้ (ผ่าน RPC) · ห้ามลบ · audit ทุก insert/update
  foreach t in array array['round', 'round_store', 'shipment', 'stock_count', 'retail_sales', 'store_payment'] loop
    execute format('create trigger b_no_delete before delete on public.%I for each row execute function app.tg_no_delete()', t);
    execute format('create trigger z_audit after insert or update on public.%I for each row execute function app.tg_audit()', t);
  end loop;
  -- บรรทัดลูก: updated_at/by + audit · ห้ามลบ
  foreach t in array array['shipment_line', 'stock_count_line', 'retail_sales_line'] loop
    execute format('create trigger b_touch_updated before update on public.%I for each row execute function app.tg_touch_updated()', t);
    execute format('create trigger b_no_delete before delete on public.%I for each row execute function app.tg_no_delete()', t);
    execute format('create trigger z_audit after insert or update on public.%I for each row execute function app.tg_audit()', t);
  end loop;
end $$;

create trigger b_append_only before update or delete on public.store_receivable
  for each row execute function app.tg_append_only();
create trigger z_audit after insert on public.store_receivable
  for each row execute function app.tg_audit();

-- ---------------------------------------------------------------------
-- Helper ของรอบ
-- ---------------------------------------------------------------------
-- รอบของร้านที่ยังไม่ปิดยอด (ล่าสุด)
create or replace function app.active_round_store(p_store_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select rs.id from public.round_store rs
  where rs.store_id = p_store_id and rs.reverses_id is null and rs.status not in ('closed', 'paid')
  order by rs.created_at desc limit 1
$$;

-- หา/สร้างรอบของร้าน: ใช้รอบเปิดของทีมที่ร้านยังไม่อยู่ ไม่มีก็สร้างรอบใหม่ (round_days จาก PL2-01)
create or replace function app.ensure_round_store(p_store_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rs    uuid := app.active_round_store(p_store_id);
  v_team  uuid;
  v_round uuid;
  v_today date := app.today_bkk();
begin
  if v_rs is not null then return v_rs; end if;
  select team_id into v_team from public.store where id = p_store_id;
  if v_team is null then raise exception 'ไม่พบร้าน'; end if;

  select r.id into v_round from public.round r
  where r.team_id = v_team and r.status = 'open' and r.reverses_id is null
    and not exists (select 1 from public.round_store x where x.round_id = r.id and x.store_id = p_store_id)
  order by r.round_no desc limit 1;

  if v_round is null then
    insert into public.round (team_id, round_no, start_date, planned_close_date, status, created_by, actor_type)
    values (v_team,
            coalesce((select max(round_no) from public.round where team_id = v_team), 0) + 1,
            v_today, v_today + app.round_days(), 'open',
            coalesce(app.my_user_id(), (select id from public.app_user where role = 'admin' order by created_at limit 1)),
            'system')
    returning id into v_round;
  end if;

  insert into public.round_store (round_id, store_id, is_reorder, status, created_by, actor_type)
  values (v_round, p_store_id,
          exists (select 1 from public.round_store x where x.store_id = p_store_id),
          'selecting',
          coalesce(app.my_user_id(), (select id from public.app_user where role = 'admin' order by created_at limit 1)),
          'system')
  returning id into v_rs;
  return v_rs;
end $$;

-- ยอดคงค้างของร้าน×รอบ (+ = ร้านยังต้องนำส่ง)
create or replace function app.round_store_balance(p_round_store_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.store_receivable where round_store_id = p_round_store_id
$$;

-- ราคาส่ง/ต้นทุนจากการรับเข้าล่าสุดของร้าน
create or replace function app.last_receipt_price(p_store_id uuid, p_sku_id uuid, out unit_cost numeric, out unit_wholesale numeric)
language sql stable security definer set search_path = '' as $$
  select m.unit_cost, m.unit_wholesale from public.stock_movement m
  where m.store_id = p_store_id and m.sku_id = p_sku_id and m.movement_type = 'receipt'
  order by m.occurred_at desc, m.created_at desc limit 1
$$;

-- บิล POS ใหม่ผูกกับรอบที่ยังเปิดอยู่ของร้าน
create or replace function app.tg_pos_line_to_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.pos_sale;
begin
  select * into v_sale from public.pos_sale where id = new.pos_sale_id;
  insert into public.stock_movement (
    store_id, owner, sku_id, round_store_id, movement_type, qty_units, unit_cost, unit_wholesale,
    source_table, source_id, occurred_at, route, channel_id, actual_actor,
    created_by, actor_type, is_test)
  values (
    new.store_id, 'project_one', new.sku_id, app.active_round_store(new.store_id), 'sale_pos', -new.qty_units,
    new.cost_per_unit, new.wholesale_per_unit,
    'pos_sale_line', new.id, v_sale.sold_at, v_sale.route, v_sale.channel_id, v_sale.actual_actor,
    new.created_by, 'system', new.is_test);
  return null;
end $$;

-- ---------------------------------------------------------------------
-- RPC 1 · B3 สร้างรอบส่งของ (admin / จัดซื้อ) — ส่งถึงร้านแล้ว รอร้านตรวจรับ
-- p_lines = [{ "sku_id": uuid, "qty": int (ชิ้น), "unit_cost": numeric|null }]
-- ---------------------------------------------------------------------
create or replace function public.create_shipment(p_store_id uuid, p_shipment_type text, p_lines jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rs   uuid;
  v_id   uuid;
  v_line record;
  v_wp   uuid;
  v_cost numeric;
begin
  if not app.has_role('admin', 'purchasing') then
    raise exception 'สร้างรอบส่งของได้เฉพาะผู้ดูแล/จัดซื้อ';
  end if;
  if p_shipment_type not in ('initial', 'refill') then
    raise exception 'ประเภทการส่งไม่ถูกต้อง';
  end if;
  if not exists (select 1 from public.store where id = p_store_id and lifecycle_status = 'opened') then
    raise exception 'ร้านนี้ยังไม่เปิด';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'ไม่มีรายการสินค้า';
  end if;

  v_rs := app.ensure_round_store(p_store_id);
  insert into public.shipment (round_store_id, shipment_type, delivered_at, status)
  values (v_rs, p_shipment_type, now(), 'delivered')
  returning id into v_id;

  for v_line in
    select (e ->> 'sku_id')::uuid as sku_id, sum((e ->> 'qty')::int)::int as qty, max((e ->> 'unit_cost')::numeric) as unit_cost
    from jsonb_array_elements(p_lines) e group by 1
  loop
    if v_line.sku_id is null or v_line.qty is null or v_line.qty <= 0 then
      raise exception 'รายการสินค้าไม่ถูกต้อง';
    end if;
    select wp.id into v_wp from public.wholesale_price wp
    where wp.sku_id = v_line.sku_id and wp.effective_from <= app.today_bkk()
      and (wp.effective_to is null or wp.effective_to >= app.today_bkk())
    order by wp.effective_from desc, wp.created_at desc limit 1;
    if v_wp is null then raise exception 'สินค้านี้ยังไม่มีราคาส่งที่มีผล (sku %)', v_line.sku_id; end if;

    -- ต้นทุนจริงมาจากใบสั่งซื้อ (ยังไม่มีโมดูล) → ใช้ที่ส่งมา หรือต้นทุนรับเข้าล่าสุดของสินค้านี้
    v_cost := coalesce(v_line.unit_cost,
      (select m.unit_cost from public.stock_movement m
       where m.sku_id = v_line.sku_id and m.movement_type = 'receipt'
       order by m.occurred_at desc, m.created_at desc limit 1));
    if v_cost is null then raise exception 'ไม่มีต้นทุนของสินค้านี้ (sku %)', v_line.sku_id; end if;

    insert into public.shipment_line (shipment_id, sku_id, qty_units_shipped, wholesale_price_id, unit_cost)
    values (v_id, v_line.sku_id, v_line.qty, v_wp, v_cost);
  end loop;

  update public.round_store
  set shipped_at = coalesce(shipped_at, app.today_bkk()),
      status = case when status in ('selecting', 'ordered') then 'shipped' else status end
  where id = v_rs;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- RPC 2 · POS ตรวจรับสินค้า (เจ้าของร้านของร้านตนเองเท่านั้น · ส่งเสริมรับแทนไม่ได้)
-- p_lines = [{ "line_id": uuid, "received": int, "rejected": int }] · ต้องครบทุกบรรทัด
-- ---------------------------------------------------------------------
create or replace function public.receive_shipment(p_shipment_id uuid, p_lines jsonb, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ship     public.shipment;
  v_store    uuid;
  v_line     record;
  v_in       jsonb;
  v_rcv      int;
  v_rej      int;
  v_any_rej  boolean := false;
  v_all_rej  boolean := true;
  v_value    numeric(12, 2) := 0;
  v_me       uuid := app.my_user_id();
begin
  select * into v_ship from public.shipment where id = p_shipment_id for update;
  if not found then raise exception 'ไม่พบรายการส่งของ'; end if;
  select store_id into v_store from public.round_store where id = v_ship.round_store_id;
  if not app.is_my_store(v_store) then
    raise exception 'ตรวจรับได้เฉพาะเจ้าของร้านของร้านนี้';
  end if;
  if v_ship.status <> 'delivered' then
    raise exception 'รายการนี้ตรวจรับไปแล้ว';
  end if;

  for v_line in
    select l.*, wp.price_per_unit from public.shipment_line l
    join public.wholesale_price wp on wp.id = l.wholesale_price_id
    where l.shipment_id = p_shipment_id
  loop
    v_in := null;
    select e into v_in from jsonb_array_elements(p_lines) e where (e ->> 'line_id')::uuid = v_line.id limit 1;
    if v_in is null then raise exception 'ยังตรวจรับไม่ครบทุกรายการ'; end if;
    v_rcv := coalesce((v_in ->> 'received')::int, -1);
    v_rej := coalesce((v_in ->> 'rejected')::int, 0);
    if v_rcv < 0 or v_rej < 0 or v_rcv + v_rej <> v_line.qty_units_shipped then
      raise exception 'จำนวนรับ + ไม่รับ ต้องเท่ากับจำนวนที่ส่ง (%)', v_line.qty_units_shipped;
    end if;
    if v_rej > 0 then v_any_rej := true; end if;
    if v_rcv > 0 then v_all_rej := false; end if;

    update public.shipment_line set qty_units_received = v_rcv, qty_units_rejected = v_rej where id = v_line.id;

    if v_rcv > 0 then
      v_value := v_value + round(v_rcv * v_line.price_per_unit, 2);
      insert into public.stock_movement (
        store_id, owner, sku_id, round_store_id, movement_type, qty_units, unit_cost, unit_wholesale,
        source_table, source_id, occurred_at, created_by, actor_type)
      values (v_store, 'project_one', v_line.sku_id, v_ship.round_store_id, 'receipt', v_rcv,
              v_line.unit_cost, v_line.price_per_unit, 'shipment_line', v_line.id, now(), v_me, 'human');
    end if;
  end loop;

  if v_any_rej and coalesce(trim(p_reason), '') = '' then
    raise exception 'มีสินค้าที่ไม่รับ — ต้องระบุเหตุผล';
  end if;

  update public.shipment
  set status = case when v_all_rej then 'rejected' when v_any_rej then 'partially_received' else 'received' end,
      received_by_owner_at = now(), approved_by = v_me, approved_at = now(),
      wholesale_value_total = v_value, reason = nullif(trim(p_reason), '')
  where id = p_shipment_id;

  if not v_all_rej then
    update public.round_store
    set received_at = coalesce(received_at, app.today_bkk()),
        status = case when status in ('selecting', 'ordered', 'shipped') then 'received' else status end
    where id = v_ship.round_store_id;
  end if;

  return jsonb_build_object('shipment_id', p_shipment_id, 'wholesale_value', v_value);
end $$;

-- ---------------------------------------------------------------------
-- RPC 3 · POS นับสต๊อก (เจ้าของร้านนับ + ยืนยันในขั้นเดียว)
-- p_lines = [{ "sku_id": uuid, "counted": int, "reason": "damaged|lost|expired|miscount", "note": text }]
-- ส่วนต่าง → stock_movement ตามเหตุผล · เสียหาย/สูญหาย → ร้านรับผิดชอบตามราคาส่ง (PL2-06)
-- ---------------------------------------------------------------------
create or replace function public.submit_stock_count(p_store_id uuid, p_count_type text, p_lines jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me     uuid := app.my_user_id();
  v_rs     uuid;
  v_count  uuid;
  v_line   record;
  v_book   int;
  v_diff   int;
  v_type   text;
  v_label  text;
  v_cl     uuid;
  v_px     record;
  v_due    numeric(12, 2) := 0;
  v_adj    int := 0;
begin
  if not app.is_my_store(p_store_id) then
    raise exception 'นับสต๊อกได้เฉพาะเจ้าของร้านของร้านนี้';
  end if;
  if p_count_type not in ('daily', 'close') then raise exception 'ประเภทการนับไม่ถูกต้อง'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'ไม่มีรายการนับ';
  end if;

  v_rs := app.ensure_round_store(p_store_id);
  insert into public.stock_count (round_store_id, count_type, counted_at, counted_by, owner_confirmed_by, owner_confirmed_at, status)
  values (v_rs, p_count_type, now(), v_me, v_me, now(), 'owner_confirmed')
  returning id into v_count;

  for v_line in
    select (e ->> 'sku_id')::uuid as sku_id, (e ->> 'counted')::int as counted,
           e ->> 'reason' as reason, nullif(trim(e ->> 'note'), '') as note
    from jsonb_array_elements(p_lines) e
  loop
    if v_line.sku_id is null or v_line.counted is null or v_line.counted < 0 then
      raise exception 'จำนวนนับไม่ถูกต้อง';
    end if;
    select coalesce(sum(qty_units), 0)::int into v_book from public.stock_movement
    where store_id = p_store_id and sku_id = v_line.sku_id and owner = 'project_one';
    v_diff := v_line.counted - v_book;

    if v_diff < 0 and coalesce(v_line.reason, '') not in ('damaged', 'lost', 'expired', 'miscount') then
      raise exception 'นับได้น้อยกว่าในระบบ — ต้องเลือกเหตุผล';
    end if;
    v_type := case when v_diff = 0 then null
                   when v_diff > 0 then 'count_adjust'
                   when v_line.reason = 'damaged' then 'damage'
                   when v_line.reason = 'lost' then 'loss'
                   when v_line.reason = 'expired' then 'expired'
                   else 'count_adjust' end;
    v_label := case v_type when 'damage' then 'เสียหาย' when 'loss' then 'สูญหาย' when 'expired' then 'หมดอายุ'
                           when 'count_adjust' then case when v_diff > 0 then 'นับได้มากกว่าในระบบ' else 'นับผิด/ปรับยอด' end end;

    insert into public.stock_count_line (stock_count_id, sku_id, qty_units_book, qty_units_on_hand,
                                         qty_units_damaged, qty_units_lost, qty_units_expired, adjust_reason)
    values (v_count, v_line.sku_id, v_book, v_line.counted,
            case when v_type = 'damage' then -v_diff else 0 end,
            case when v_type = 'loss' then -v_diff else 0 end,
            case when v_type = 'expired' then -v_diff else 0 end,
            case when v_type is null then null else concat_ws(' · ', v_label, v_line.note) end)
    returning id into v_cl;

    if v_type is not null then
      v_adj := v_adj + 1;
      select * into v_px from app.last_receipt_price(p_store_id, v_line.sku_id);
      insert into public.stock_movement (
        store_id, owner, sku_id, round_store_id, movement_type, qty_units, unit_cost, unit_wholesale,
        source_table, source_id, occurred_at, created_by, actor_type, reason)
      values (p_store_id, 'project_one', v_line.sku_id, v_rs, v_type, v_diff,
              coalesce(v_px.unit_cost, 0), coalesce(v_px.unit_wholesale, 0),
              'stock_count_line', v_cl, now(), v_me, 'human', concat_ws(' · ', v_label, v_line.note));

      if v_type in ('damage', 'loss') and coalesce(v_px.unit_wholesale, 0) > 0 then
        insert into public.store_receivable (store_id, round_store_id, entry_type, amount, source_table, source_id, created_by, actor_type, reason)
        values (p_store_id, v_rs, 'damage_loss_due', round(-v_diff * v_px.unit_wholesale, 2),
                'stock_count_line', v_cl, v_me, 'system', v_label);
        v_due := v_due + round(-v_diff * v_px.unit_wholesale, 2);
      end if;
    end if;
  end loop;

  if p_count_type = 'close' then
    update public.round_store set status = 'counting' where id = v_rs and status in ('received', 'shipped');
  end if;
  return jsonb_build_object('stock_count_id', v_count, 'adjusted_lines', v_adj, 'damage_loss_due', v_due);
end $$;

-- ---------------------------------------------------------------------
-- RPC 4 · B4 ปิดยอดรอบจากบิล POS (admin / บัญชี) → ยอดที่ร้านต้องนำส่ง
-- ช่วงบิล = หลังการปิดยอดครั้งก่อนของร้าน ถึงตอนนี้ · นับเฉพาะบิลที่ไม่ถูกกลับรายการ
-- ---------------------------------------------------------------------
create or replace function public.close_round_store(p_round_store_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rs      public.round_store;
  v_start   timestamptz;
  v_end     timestamptz := now();
  v_rsale   uuid;
  v_count   uuid;
  v_r       numeric(12, 2);
  v_w       numeric(12, 2);
  v_c       numeric(12, 2);
begin
  if not app.has_role('admin', 'accounting') then
    raise exception 'ปิดยอดได้เฉพาะผู้ดูแล/บัญชี';
  end if;
  select * into v_rs from public.round_store where id = p_round_store_id for update;
  if not found then raise exception 'ไม่พบรอบของร้าน'; end if;
  if v_rs.status not in ('received', 'counting') then
    raise exception 'ปิดยอดได้เฉพาะรอบที่รับของแล้วและยังไม่ปิด (สถานะ %)', v_rs.status;
  end if;

  select coalesce(max(s.period_end), '-infinity'::timestamptz) into v_start
  from public.retail_sales s join public.round_store r on r.id = s.round_store_id
  where r.store_id = v_rs.store_id and s.status = 'closed';

  select c.id into v_count from public.stock_count c
  where c.round_store_id = p_round_store_id and c.status in ('owner_confirmed', 'audited')
  order by (c.count_type = 'close') desc, c.counted_at desc limit 1;

  insert into public.retail_sales (round_store_id, close_count_id, method, period_start, period_end,
                                   retail_total, wholesale_total, cost_total)
  values (p_round_store_id, v_count, 'pos', v_start, v_end, 0, 0, 0)
  returning id into v_rsale;

  insert into public.retail_sales_line (retail_sales_id, sku_id, qty_sold, retail_price_per_unit, wholesale_per_unit, cost_per_unit)
  select v_rsale, l.sku_id, sum(l.qty_units)::int, l.retail_price_per_unit, l.wholesale_per_unit, l.cost_per_unit
  from public.pos_sale_line l join public.pos_sale s on s.id = l.pos_sale_id
  where s.store_id = v_rs.store_id and s.status = 'completed' and s.reverses_id is null
    and not exists (select 1 from public.pos_sale x where x.reverses_id = s.id)
    and s.sold_at > v_start and s.sold_at <= v_end
  group by l.sku_id, l.retail_price_per_unit, l.wholesale_per_unit, l.cost_per_unit;

  select coalesce(sum(retail_value), 0), coalesce(sum(wholesale_value), 0), coalesce(sum(cost_value), 0)
  into v_r, v_w, v_c from public.retail_sales_line where retail_sales_id = v_rsale;

  -- ตั้งยอดรวมหลังรวมบรรทัด (ตาราง Transaction แก้ได้ · audit_log เก็บค่าเดิม)
  update public.retail_sales set retail_total = v_r, wholesale_total = v_w, cost_total = v_c where id = v_rsale;

  if v_w > 0 then
    insert into public.store_receivable (store_id, round_store_id, entry_type, amount, source_table, source_id, actor_type)
    values (v_rs.store_id, p_round_store_id, 'sold_wholesale_due', v_w, 'retail_sales', v_rsale, 'system');
  end if;

  update public.round_store
  set closed_at = app.today_bkk(),
      status = case when app.round_store_balance(p_round_store_id) <= 0 then 'paid' else 'closed' end,
      paid_at = case when app.round_store_balance(p_round_store_id) <= 0 then app.today_bkk() end
  where id = p_round_store_id;

  return jsonb_build_object('retail_sales_id', v_rsale, 'retail_total', v_r, 'wholesale_total', v_w,
                            'balance', app.round_store_balance(p_round_store_id));
end $$;

-- ---------------------------------------------------------------------
-- RPC 5 · POS ร้านแจ้งนำส่งเงิน (เจ้าของร้าน) → รอบัญชียืนยัน
-- ---------------------------------------------------------------------
create or replace function public.submit_store_payment(p_round_store_id uuid, p_amount numeric, p_method text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rs      public.round_store;
  v_pending numeric;
  v_id      uuid;
begin
  select * into v_rs from public.round_store where id = p_round_store_id;
  if not found or not app.is_my_store(v_rs.store_id) then
    raise exception 'แจ้งนำส่งได้เฉพาะเจ้าของร้านของร้านนี้';
  end if;
  if v_rs.status <> 'closed' then raise exception 'รอบนี้ยังไม่ปิดยอด หรือชำระครบแล้ว'; end if;
  if p_method not in ('promptpay', 'transfer', 'cash') then raise exception 'วิธีชำระไม่ถูกต้อง'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'จำนวนเงินไม่ถูกต้อง'; end if;

  select coalesce(sum(amount), 0) into v_pending from public.store_payment
  where round_store_id = p_round_store_id and status = 'submitted';
  if p_amount + v_pending > app.round_store_balance(p_round_store_id) then
    raise exception 'จำนวนเงินเกินยอดคงค้าง (คงค้าง % · รอยืนยัน %)', app.round_store_balance(p_round_store_id), v_pending;
  end if;

  insert into public.store_payment (store_id, round_store_id, amount, paid_at, method, status)
  values (v_rs.store_id, p_round_store_id, round(p_amount, 2), now(), p_method, 'submitted')
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- RPC 6 · B4 บัญชียืนยัน/ปฏิเสธเงินนำส่ง (ผู้ยืนยันต้องไม่ใช่ผู้แจ้ง)
-- ---------------------------------------------------------------------
create or replace function public.review_store_payment(p_payment_id uuid, p_confirm boolean, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pay public.store_payment;
  v_me  uuid := app.my_user_id();
  v_bal numeric;
begin
  if not app.has_role('accounting', 'admin') then
    raise exception 'ยืนยันรับเงินได้เฉพาะบัญชี/ผู้ดูแล';
  end if;
  select * into v_pay from public.store_payment where id = p_payment_id for update;
  if not found then raise exception 'ไม่พบรายการนำส่ง'; end if;
  if v_pay.created_by = v_me then raise exception 'ผู้ยืนยันต้องไม่ใช่ผู้แจ้งนำส่ง'; end if;
  if v_pay.status <> 'submitted' then raise exception 'รายการนี้ตรวจแล้ว'; end if;

  if not p_confirm then
    if coalesce(trim(p_reason), '') = '' then raise exception 'ปฏิเสธต้องระบุเหตุผล'; end if;
    update public.store_payment set status = 'rejected', reason = trim(p_reason), approved_by = v_me, approved_at = now()
    where id = p_payment_id;
    return jsonb_build_object('status', 'rejected');
  end if;

  update public.store_payment
  set status = 'confirmed', confirmed_by_accounting = v_me, approved_by = v_me, approved_at = now()
  where id = p_payment_id;
  insert into public.store_receivable (store_id, round_store_id, entry_type, amount, source_table, source_id, created_by, actor_type)
  values (v_pay.store_id, v_pay.round_store_id, 'payment', -v_pay.amount, 'store_payment', p_payment_id, v_me, 'human');

  v_bal := app.round_store_balance(v_pay.round_store_id);
  if v_bal <= 0 then
    update public.round_store set paid_at = app.today_bkk(), status = 'paid'
    where id = v_pay.round_store_id and status = 'closed';
  end if;
  return jsonb_build_object('status', 'confirmed', 'balance', v_bal);
end $$;

-- ---------------------------------------------------------------------
-- อ่าน (security invoker = RLS ของผู้เรียก)
-- ---------------------------------------------------------------------
-- P6 / B2: สต๊อกฝากขายราย SKU ของร้าน
-- ใกล้หมด = เหลือไม่พอขายอีก 7 วันตามยอดขายจริง 7 วันล่าสุด (ไม่ใช่ค่าตั้งเอง) · เสนอเติม = ขายไปตั้งแต่รับเข้าครั้งล่าสุด
create or replace function public.store_stock(p_store_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with mv as (
    select m.sku_id,
           sum(m.qty_units)::int as on_hand,
           max(m.occurred_at) filter (where m.movement_type = 'receipt') as last_receipt_at,
           coalesce(-sum(m.qty_units) filter (where m.movement_type = 'sale_pos' and m.occurred_at >= now() - interval '7 days'), 0)::int as sold_7d
    from public.stock_movement m
    where m.store_id = p_store_id and m.owner = 'project_one'
    group by m.sku_id
  ),
  since as (
    select mv.sku_id,
           coalesce((select -sum(m.qty_units) from public.stock_movement m
                     where m.store_id = p_store_id and m.sku_id = mv.sku_id and m.movement_type = 'sale_pos'
                       and m.occurred_at > mv.last_receipt_at), 0)::int as sold_since_receipt
    from mv
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'sku_id', k.id, 'sku_code', k.sku_code, 'name', p.name_th, 'size_desc', k.size_desc,
           'base_uom', k.base_uom, 'units_per_pack', k.units_per_pack,
           'on_hand', mv.on_hand, 'sold_7d', mv.sold_7d, 'sold_since_receipt', since.sold_since_receipt,
           'last_receipt_at', mv.last_receipt_at,
           'unit_wholesale', (select x.unit_wholesale from app.last_receipt_price(p_store_id, k.id) x),
           'low', mv.on_hand <= 0 or (mv.sold_7d > 0 and mv.on_hand < mv.sold_7d))
         order by (mv.on_hand <= 0 or (mv.sold_7d > 0 and mv.on_hand < mv.sold_7d)) desc, k.sku_code), '[]'::jsonb)
  from mv
  join since on since.sku_id = mv.sku_id
  join public.sku k on k.id = mv.sku_id
  join public.product p on p.id = k.product_id
  where app.can_see_store(p_store_id)
$$;

-- POS: รอบ/การส่งของ/ยอดนำส่งของร้าน
create or replace function public.store_cycle(p_store_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with last_close as (
    select coalesce(max(s.period_end), '-infinity'::timestamptz) as t
    from public.retail_sales s join public.round_store r on r.id = s.round_store_id
    where r.store_id = p_store_id and s.status = 'closed'
  ),
  open_sales as (
    select coalesce(sum(l.line_total), 0) as retail, coalesce(sum(round(l.qty_units * l.wholesale_per_unit, 2)), 0) as wholesale,
           count(distinct l.pos_sale_id) as bills
    from public.pos_sale_line l join public.pos_sale s on s.id = l.pos_sale_id, last_close
    where s.store_id = p_store_id and s.status = 'completed' and s.reverses_id is null and s.sold_at > last_close.t
  )
  select jsonb_build_object(
    'since_last_close', (select jsonb_build_object('from', nullif(t, '-infinity'::timestamptz)) from last_close)
                        || (select jsonb_build_object('retail', retail, 'wholesale', wholesale, 'bills', bills) from open_sales),
    'pending_shipments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', sh.id, 'shipment_type', sh.shipment_type, 'delivered_at', sh.delivered_at,
               'lines', (select jsonb_agg(jsonb_build_object(
                                 'line_id', l.id, 'sku_id', l.sku_id, 'name', p.name_th, 'size_desc', k.size_desc,
                                 'sku_code', k.sku_code, 'qty', l.qty_units_shipped, 'units_per_pack', k.units_per_pack)
                               order by k.sku_code)
                         from public.shipment_line l join public.sku k on k.id = l.sku_id join public.product p on p.id = k.product_id
                         where l.shipment_id = sh.id))
             order by sh.delivered_at)
      from public.shipment sh join public.round_store rs on rs.id = sh.round_store_id
      where rs.store_id = p_store_id and sh.status = 'delivered'), '[]'::jsonb),
    'rounds', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select rs.id, r.round_no, rs.status, rs.received_at, rs.closed_at, rs.paid_at, rs.created_at,
               (select coalesce(sum(amount), 0) from public.store_receivable sr
                 where sr.round_store_id = rs.id and sr.amount > 0) as due,
               (select coalesce(-sum(amount), 0) from public.store_receivable sr
                 where sr.round_store_id = rs.id and sr.entry_type = 'payment') as paid,
               (select coalesce(sum(amount), 0) from public.store_payment sp
                 where sp.round_store_id = rs.id and sp.status = 'submitted') as pending,
               (select coalesce(sum(amount), 0) from public.store_receivable sr where sr.round_store_id = rs.id) as balance,
               (select s.retail_total from public.retail_sales s where s.round_store_id = rs.id and s.status = 'closed') as retail_total
        from public.round_store rs join public.round r on r.id = rs.round_id
        where rs.store_id = p_store_id
        order by rs.created_at desc limit 6) x), '[]'::jsonb)
  )
  where app.can_see_store(p_store_id)
$$;

-- B2–B4: ภาพรวมทุกร้านที่ผู้เรียกเห็น
create or replace function public.admin_overview()
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'as_of', now(),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', st.id, 'code', st.code, 'name', st.name,
               'stock_units', coalesce(sv.units, 0),
               'stock_wholesale_value', coalesce(sv.value, 0),
               'low_count', (select count(*) from jsonb_array_elements(public.store_stock(st.id)) e where (e ->> 'low')::boolean),
               'active_round', (select jsonb_build_object('id', rs.id, 'round_no', r.round_no, 'status', rs.status,
                                                          'received_at', rs.received_at)
                                from public.round_store rs join public.round r on r.id = rs.round_id
                                where rs.id = app.active_round_store(st.id)),
               'balance', (select coalesce(sum(amount), 0) from public.store_receivable sr where sr.store_id = st.id))
             order by st.code)
      from public.store st
      left join lateral (
        select sum(on_hand)::int as units, sum(on_hand * px)::numeric(12, 2) as value
        from (select m.sku_id, sum(m.qty_units) as on_hand,
                     (select x.unit_wholesale from app.last_receipt_price(st.id, m.sku_id) x) as px
              from public.stock_movement m where m.store_id = st.id and m.owner = 'project_one'
              group by m.sku_id) q
      ) sv on true
      where st.lifecycle_status = 'opened'), '[]'::jsonb),
    'shipments', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select sh.id, sh.shipment_type, sh.status, sh.delivered_at, sh.received_by_owner_at, sh.created_at,
               sh.wholesale_value_total, sh.reason, st.code as store_code, st.name as store_name, r.round_no,
               (select sum(qty_units_shipped) from public.shipment_line l where l.shipment_id = sh.id)::int as units_shipped,
               (select sum(qty_units_received) from public.shipment_line l where l.shipment_id = sh.id)::int as units_received,
               (select sum(qty_units_rejected) from public.shipment_line l where l.shipment_id = sh.id)::int as units_rejected
        from public.shipment sh
        join public.round_store rs on rs.id = sh.round_store_id
        join public.round r on r.id = rs.round_id
        join public.store st on st.id = rs.store_id
        order by sh.created_at desc limit 30) x), '[]'::jsonb),
    'rounds', coalesce((
      select jsonb_agg(x order by x.store_code, x.created_at desc) from (
        select rs.id, rs.status, rs.received_at, rs.closed_at, rs.paid_at, rs.created_at, r.round_no,
               st.code as store_code, st.name as store_name,
               s.retail_total, s.wholesale_total, s.verification_status, s.period_start, s.period_end,
               (select coalesce(sum(amount), 0) from public.store_receivable sr where sr.round_store_id = rs.id and sr.amount > 0) as due,
               (select coalesce(-sum(amount), 0) from public.store_receivable sr where sr.round_store_id = rs.id and sr.entry_type = 'payment') as paid,
               (select coalesce(sum(amount), 0) from public.store_receivable sr where sr.round_store_id = rs.id) as balance
        from public.round_store rs
        join public.round r on r.id = rs.round_id
        join public.store st on st.id = rs.store_id
        left join public.retail_sales s on s.round_store_id = rs.id and s.status = 'closed'
        order by rs.created_at desc limit 40) x), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(x order by x.paid_at desc) from (
        select sp.id, sp.amount, sp.method, sp.status, sp.paid_at, sp.approved_at, sp.reason, sp.round_store_id,
               st.code as store_code, st.name as store_name, r.round_no
        from public.store_payment sp
        join public.round_store rs on rs.id = sp.round_store_id
        join public.round r on r.id = rs.round_id
        join public.store st on st.id = sp.store_id
        order by sp.paid_at desc limit 30) x), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- B1 ทีวี: เพิ่ม "เงินรับจริง" = เงินนำส่งที่บัญชียืนยันแล้ว (ยอด 3 ประเภทแยกกัน)
-- ---------------------------------------------------------------------
create or replace function public.tv_summary()
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select ((now() at time zone 'Asia/Bangkok')::date)::timestamp at time zone 'Asia/Bangkok' as day_start,
           (((now() at time zone 'Asia/Bangkok')::date) - 6)::timestamp at time zone 'Asia/Bangkok' as week_start
  ),
  sales as (
    select s.* from public.pos_sale s
    where s.status = 'completed' and s.reverses_id is null
      and not exists (select 1 from public.pos_sale r where r.reverses_id = s.id)
  ),
  receipts as (
    select m.store_id, m.occurred_at, m.qty_units * m.unit_wholesale as value
    from public.stock_movement m where m.movement_type = 'receipt'
  ),
  paid as (
    select p.approved_at, p.amount from public.store_payment p where p.status = 'confirmed'
  ),
  stores as (
    select st.id, st.code, st.name from public.store st where st.lifecycle_status = 'opened'
  )
  select jsonb_build_object(
    'as_of', now(),
    'today', jsonb_build_object(
      'retail_total', (select coalesce(sum(total_amount), 0) from sales, bounds where sold_at >= day_start),
      'bill_count',   (select count(*) from sales, bounds where sold_at >= day_start),
      'delivered_wholesale', (select coalesce(sum(value), 0) from receipts, bounds where occurred_at >= day_start),
      'cash_received', (select coalesce(sum(amount), 0) from paid, bounds where approved_at >= day_start)
    ),
    'week', jsonb_build_object(
      'retail_total', (select coalesce(sum(total_amount), 0) from sales, bounds where sold_at >= week_start),
      'bill_count',   (select count(*) from sales, bounds where sold_at >= week_start),
      'delivered_wholesale', (select coalesce(sum(value), 0) from receipts, bounds where occurred_at >= week_start),
      'cash_received', (select coalesce(sum(amount), 0) from paid, bounds where approved_at >= week_start)
    ),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', st.id, 'code', st.code, 'name', st.name,
               'retail_today', coalesce(t.total, 0), 'bills_today', coalesce(t.n, 0),
               'last_sold_at', t.last_at) order by st.code)
      from stores st
      left join lateral (
        select sum(s.total_amount) as total, count(*) as n, max(s.sold_at) as last_at
        from sales s, bounds b where s.store_id = st.id and s.sold_at >= b.day_start
      ) t on true
    ), '[]'::jsonb),
    'feed', coalesce((
      select jsonb_agg(f order by f.sold_at desc) from (
        select s.id, s.store_id, s.sold_at, s.total_amount, s.payment_method, st.name as store_name,
               (select coalesce(sum(l.qty_units), 0) from public.pos_sale_line l where l.pos_sale_id = s.id) as units
        from sales s join public.store st on st.id = s.store_id
        order by s.sold_at desc limit 12
      ) f
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- RLS — อ่านตามร้านที่เห็นได้ · เขียนผ่าน RPC เท่านั้น
-- ---------------------------------------------------------------------
alter table public.round             enable row level security;
alter table public.round_store       enable row level security;
alter table public.shipment          enable row level security;
alter table public.shipment_line     enable row level security;
alter table public.stock_count       enable row level security;
alter table public.stock_count_line  enable row level security;
alter table public.retail_sales      enable row level security;
alter table public.retail_sales_line enable row level security;
alter table public.store_receivable  enable row level security;
alter table public.store_payment     enable row level security;

create policy round_read on public.round for select to authenticated using (true);
create policy round_store_read on public.round_store for select to authenticated using (app.can_see_store(store_id));
create policy shipment_read on public.shipment for select to authenticated
  using (exists (select 1 from public.round_store rs where rs.id = round_store_id and app.can_see_store(rs.store_id)));
create policy shipment_line_read on public.shipment_line for select to authenticated
  using (exists (select 1 from public.shipment sh join public.round_store rs on rs.id = sh.round_store_id
                 where sh.id = shipment_id and app.can_see_store(rs.store_id)));
create policy stock_count_read on public.stock_count for select to authenticated
  using (exists (select 1 from public.round_store rs where rs.id = round_store_id and app.can_see_store(rs.store_id)));
create policy stock_count_line_read on public.stock_count_line for select to authenticated
  using (exists (select 1 from public.stock_count c join public.round_store rs on rs.id = c.round_store_id
                 where c.id = stock_count_id and app.can_see_store(rs.store_id)));
create policy retail_sales_read on public.retail_sales for select to authenticated
  using (exists (select 1 from public.round_store rs where rs.id = round_store_id and app.can_see_store(rs.store_id)));
create policy retail_sales_line_read on public.retail_sales_line for select to authenticated
  using (exists (select 1 from public.retail_sales s join public.round_store rs on rs.id = s.round_store_id
                 where s.id = retail_sales_id and app.can_see_store(rs.store_id)));
create policy store_receivable_read on public.store_receivable for select to authenticated using (app.can_see_store(store_id));
create policy store_payment_read on public.store_payment for select to authenticated using (app.can_see_store(store_id));

revoke all on public.round, public.round_store, public.shipment, public.shipment_line, public.stock_count,
              public.stock_count_line, public.retail_sales, public.retail_sales_line, public.store_receivable,
              public.store_payment from anon;

-- RPC: เรียกได้เฉพาะผู้ใช้ที่ login (บทบาทตรวจในฟังก์ชัน)
revoke all on function public.create_shipment(uuid, text, jsonb) from public, anon;
revoke all on function public.receive_shipment(uuid, jsonb, text) from public, anon;
revoke all on function public.submit_stock_count(uuid, text, jsonb) from public, anon;
revoke all on function public.close_round_store(uuid) from public, anon;
revoke all on function public.submit_store_payment(uuid, numeric, text) from public, anon;
revoke all on function public.review_store_payment(uuid, boolean, text) from public, anon;
revoke all on function public.store_stock(uuid) from public, anon;
revoke all on function public.store_cycle(uuid) from public, anon;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.create_shipment(uuid, text, jsonb) to authenticated;
grant execute on function public.receive_shipment(uuid, jsonb, text) to authenticated;
grant execute on function public.submit_stock_count(uuid, text, jsonb) to authenticated;
grant execute on function public.close_round_store(uuid) to authenticated;
grant execute on function public.submit_store_payment(uuid, numeric, text) to authenticated;
grant execute on function public.review_store_payment(uuid, boolean, text) to authenticated;
grant execute on function public.store_stock(uuid) to authenticated;
grant execute on function public.store_cycle(uuid) to authenticated;
grant execute on function public.admin_overview() to authenticated;

-- Realtime: ทีวี/หลังบ้านขยับเมื่อมีการส่งของ ตรวจรับ หรือรับเงิน
alter publication supabase_realtime add table public.shipment, public.store_payment;

-- ---------------------------------------------------------------------
-- ข้อมูลเดิมจาก seed (มีรับเข้าแต่ยังไม่มีรอบ) → สร้างรอบที่ "รับของแล้ว" ให้ทุกร้านที่เปิด
-- ทำเฉพาะ demo_mode และเมื่อมีผู้ดูแลแล้ว (ฐานข้อมูลว่างจะข้ามไป)
-- ---------------------------------------------------------------------
do $$
declare
  v_admin uuid := (select id from public.app_user where role = 'admin' order by created_at limit 1);
  v_st    record;
  v_round uuid;
  v_start date;
begin
  if v_admin is null or not app.is_demo() then return; end if;
  for v_st in
    select s.id, s.team_id, min(m.occurred_at) as first_receipt
    from public.store s join public.stock_movement m on m.store_id = s.id and m.movement_type = 'receipt'
    where s.lifecycle_status = 'opened' and not exists (select 1 from public.round_store rs where rs.store_id = s.id)
    group by s.id, s.team_id
  loop
    v_start := (v_st.first_receipt at time zone 'Asia/Bangkok')::date;
    select id into v_round from public.round where team_id = v_st.team_id and round_no = 1;
    if v_round is null then
      insert into public.round (team_id, round_no, start_date, planned_close_date, status, created_by, actor_type, reason)
      values (v_st.team_id, 1, v_start, v_start + app.round_days(), 'open', v_admin, 'system', 'สร้างจากข้อมูล seed เดิม')
      returning id into v_round;
    end if;
    insert into public.round_store (round_id, store_id, shipped_at, received_at, status, created_by, actor_type, reason)
    values (v_round, v_st.id, v_start, v_start, 'received', v_admin, 'system', 'สร้างจากข้อมูล seed เดิม');
  end loop;
end $$;
