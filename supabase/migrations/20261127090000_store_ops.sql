-- =====================================================================
-- ONE MART · Sales Demo · Migration ชุด 3 — งานหน้าร้าน (ส่วน I · SD-06 เฟส 2)
-- ① รายงานร้าน + ปิดยอดประจำวัน ② ยกเลิกบิล (รายการกลับ) ③ P5 ราคาขายของร้าน
-- ④ สินค้าของร้านเอง (SD-03 ทางเลือก ข) ⑤ ขายเชื่อ (SD-05)
--
-- ส่วนต่างจาก DD 101026 (SD-08 · DD ไม่มีตารางเหล่านี้):
--   1. store_item — สินค้าของร้านเอง (ไม่ใช่ของ P1) · ไม่มีสต๊อก (ทางเลือก ค อยู่ Backlog)
--   2. pos_sale_line เพิ่ม owner ('project_one' | 'store') · store_item_id · item_name · sku_id/store_price_id NULL ได้เมื่อ owner = store
--   3. pos_sale.payment_method เพิ่ม 'credit'
--   4. store_customer + customer_credit_entry (Ledger) — ลูกหนี้ของร้าน · ชื่อเห็นเฉพาะเจ้าของร้าน (RLS)
--      audit_log ของ store_customer ตัดชื่อ/เบอร์ออก (ผู้อ่าน audit_log คือฝ่าย P1)
--   5. pos_day_close (Ledger) — ปิดยอดประจำวันของร้าน (นับเงินสดในลิ้นชัก)
-- กติกา:
--   · ยอดนำส่ง P1 ยอดผลประโยชน์ และตัวเลข P1 บนทีวี นับเฉพาะ owner = project_one (SD-03 · SD-04 ระหว่างรอ = ไม่นับ)
--   · บิลเชื่อนับเป็นยอดขายแล้ว ร้านยังต้องนำส่ง P1 ตามปกติ (SD-05)
--   · ยกเลิกบิล = บิลกลับรายการ + คืนสต๊อก (ไม่แก้บิลเดิม) · เจ้าของร้านทำได้เฉพาะบิลที่ยังไม่อยู่ในรอบที่ปิดยอดแล้ว
-- =====================================================================

-- ---------------------------------------------------------------------
-- ④ สินค้าของร้านเอง
-- ---------------------------------------------------------------------
create table public.store_item (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.store (id),
  name         text not null check (length(trim(name)) between 1 and 80),
  barcode      text,
  retail_price numeric(12, 2) not null check (retail_price > 0),
  status       text not null default 'active' check (status in ('active', 'inactive')),
  created_at   timestamptz not null default now(),
  created_by   uuid not null default app.my_user_id() references public.app_user (id),
  updated_at   timestamptz,
  updated_by   uuid references public.app_user (id),
  is_test      boolean not null default false
);
create unique index store_item_barcode_uq on public.store_item (store_id, barcode) where barcode is not null;
create index on public.store_item (store_id, status);

-- บาร์โค้ดชนกับ SKU ของ P1 ⇒ นับเป็นของ P1 (SD-03) จึงลงทะเบียนเป็นของร้านไม่ได้
create or replace function app.tg_store_item_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.barcode := nullif(regexp_replace(coalesce(new.barcode, ''), '\s+', '', 'g'), '');
  new.name := trim(new.name);
  if new.barcode is not null and exists (select 1 from public.barcode b where b.barcode = new.barcode) then
    raise exception 'บาร์โค้ดนี้เป็นสินค้าของ P1 — ขายผ่านรายการสินค้า P1 (SD-03)';
  end if;
  if tg_op = 'UPDATE' and new.store_id <> old.store_id then
    raise exception 'ย้ายสินค้าข้ามร้านไม่ได้';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- ⑤ ลูกหนี้ของร้าน (ขายเชื่อ)
-- ---------------------------------------------------------------------
create table public.store_customer (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.store (id),
  nickname     text not null check (length(trim(nickname)) between 1 and 60),
  phone        text,
  credit_limit numeric(12, 2) check (credit_limit is null or credit_limit >= 0),   -- ร้านตั้งเอง · NULL = ไม่จำกัด
  note         text,
  status       text not null default 'active' check (status in ('active', 'inactive')),
  created_at   timestamptz not null default now(),
  created_by   uuid not null default app.my_user_id() references public.app_user (id),
  updated_at   timestamptz,
  updated_by   uuid references public.app_user (id),
  is_test      boolean not null default false,
  unique (store_id, nickname)
);

create table public.customer_credit_entry (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.store (id),
  customer_id uuid not null references public.store_customer (id),
  entry_type  text not null check (entry_type in ('credit_sale', 'repayment', 'reversal')),
  amount      numeric(12, 2) not null check (amount <> 0),   -- + ลูกค้าค้างร้าน / − ชำระแล้ว
  pos_sale_id uuid references public.pos_sale (id),
  due_date    date,
  method      text check (method is null or method in ('cash', 'transfer')),
  created_at  timestamptz not null default now(),
  created_by  uuid not null default app.my_user_id() references public.app_user (id),
  actor_type  public.actor_type not null default 'human',
  reason      text,
  reverses_id uuid references public.customer_credit_entry (id),
  is_test     boolean not null default false,
  unique (pos_sale_id, entry_type),
  check ((entry_type = 'credit_sale' and amount > 0 and pos_sale_id is not null)
      or (entry_type = 'repayment' and amount < 0 and method is not null)
      or (entry_type = 'reversal' and reverses_id is not null and reason is not null))
);
create index on public.customer_credit_entry (customer_id, created_at);
create index on public.customer_credit_entry (store_id, created_at);

-- audit_log ของลูกหนี้: ไม่เก็บชื่อ/เบอร์/โน้ต (ฝ่าย P1 อ่าน audit_log ได้ · SD-05)
create or replace function app.tg_audit_redacted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := app.my_user_id();
  v_hide text[] := array['nickname', 'phone', 'note'];
begin
  insert into public.audit_log (table_name, row_id, action, actor_user_id, actor_type, before_data, after_data, is_test)
  values (tg_table_name, new.id, lower(tg_op), v_me,
          case when v_me is null then 'system'::public.actor_type else 'human'::public.actor_type end,
          case when tg_op = 'INSERT' then null else to_jsonb(old) - v_hide end,
          to_jsonb(new) - v_hide, app.is_demo() or coalesce(new.is_test, false));
  return null;
end $$;

-- ---------------------------------------------------------------------
-- ① ปิดยอดประจำวัน
-- ---------------------------------------------------------------------
create table public.pos_day_close (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.store (id),
  business_date date not null,
  opening_cash  numeric(12, 2) not null default 0 check (opening_cash >= 0),   -- เงินทอนตั้งต้นในลิ้นชัก
  expected_cash numeric(12, 2) not null,
  counted_cash  numeric(12, 2) not null check (counted_cash >= 0),
  cash_diff     numeric(12, 2) generated always as (counted_cash - expected_cash) stored,
  summary       jsonb not null,                                               -- สรุปยอด ณ ตอนปิด
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid not null default app.my_user_id() references public.app_user (id),
  actor_type    public.actor_type not null default 'human',
  is_test       boolean not null default false
);
create index on public.pos_day_close (store_id, business_date);

-- ---------------------------------------------------------------------
-- ②③④⑤ ปรับตาราง POS เดิม
-- ---------------------------------------------------------------------
alter table public.pos_sale drop constraint pos_sale_payment_method_check;
alter table public.pos_sale add constraint pos_sale_payment_method_check
  check (payment_method in ('cash', 'promptpay_demo', 'credit'));

alter table public.pos_sale_line
  add column owner text not null default 'project_one' check (owner in ('project_one', 'store')),
  add column store_item_id uuid references public.store_item (id),
  add column item_name text,
  alter column sku_id drop not null,
  alter column store_price_id drop not null;
alter table public.pos_sale_line add constraint pos_sale_line_owner_shape check (
  (owner = 'project_one' and sku_id is not null and store_price_id is not null and store_item_id is null)
  or (owner = 'store' and sku_id is null and store_price_id is null and item_name is not null
      and wholesale_per_unit = 0 and cost_per_unit = 0));
create index on public.pos_sale (reverses_id);

-- ---------------------------------------------------------------------
-- Trigger
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['store_item', 'store_customer', 'customer_credit_entry', 'pos_day_close'] loop
    execute format('create trigger a_force_is_test before insert on public.%I for each row execute function app.tg_force_is_test()', t);
  end loop;
  foreach t in array array['store_item', 'store_customer'] loop
    execute format('create trigger b_touch_updated before update on public.%I for each row execute function app.tg_touch_updated()', t);
    execute format('create trigger b_no_delete before delete on public.%I for each row execute function app.tg_no_delete()', t);
  end loop;
  foreach t in array array['customer_credit_entry', 'pos_day_close'] loop
    execute format('create trigger b_append_only before update or delete on public.%I for each row execute function app.tg_append_only()', t);
    execute format('create trigger z_audit after insert on public.%I for each row execute function app.tg_audit()', t);
  end loop;
end $$;
create trigger c_guard before insert or update on public.store_item
  for each row execute function app.tg_store_item_guard();
create trigger z_audit after insert or update on public.store_item
  for each row execute function app.tg_audit();
create trigger z_audit after insert or update on public.store_customer
  for each row execute function app.tg_audit_redacted();

-- บรรทัดบิล: ของ P1 เติม snapshot ราคา/ต้นทุนจากฐานข้อมูล · ของร้านเอง ราคาส่ง/ต้นทุน = 0 และไม่ตัดสต๊อก P1
create or replace function app.tg_pos_line_fill() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_price   public.store_price;
  v_receipt record;
  v_item    public.store_item;
begin
  select store_id into new.store_id from public.pos_sale where id = new.pos_sale_id;

  if new.owner = 'store' then
    if new.store_item_id is not null then
      select * into v_item from public.store_item
      where id = new.store_item_id and store_id = new.store_id and status = 'active';
      if not found then raise exception 'ไม่พบสินค้าของร้านรายการนี้'; end if;
      new.item_name := v_item.name;
      new.retail_price_per_unit := v_item.retail_price;
    else
      new.item_name := coalesce(nullif(trim(new.item_name), ''), 'สินค้าอื่นของร้าน');
    end if;
    if new.retail_price_per_unit is null or new.retail_price_per_unit <= 0 then
      raise exception 'ราคาสินค้าของร้านต้องมากกว่า 0';
    end if;
    new.sku_id := null;
    new.store_price_id := null;
    new.recommended_price_per_unit := null;
    new.wholesale_per_unit := 0;
    new.cost_per_unit := 0;
    return new;
  end if;

  v_price := app.current_store_price(new.store_id, new.sku_id);
  if v_price.id is null then
    raise exception 'ยังไม่ได้ตั้งราคาขายของสินค้านี้ในร้าน (sku %)', new.sku_id;
  end if;
  new.store_price_id := v_price.id;
  new.retail_price_per_unit := v_price.retail_price_per_unit;
  new.recommended_price_per_unit := app.current_recommended_price(new.sku_id);

  select unit_cost, unit_wholesale into v_receipt
  from public.stock_movement
  where store_id = new.store_id and sku_id = new.sku_id and movement_type = 'receipt'
  order by occurred_at desc, created_at desc
  limit 1;
  if not found then
    raise exception 'สินค้านี้ยังไม่ได้รับเข้าร้านแบบฝากขาย (sku %)', new.sku_id;
  end if;
  new.wholesale_per_unit := v_receipt.unit_wholesale;
  new.cost_per_unit := v_receipt.unit_cost;
  return new;
end $$;

create or replace function app.tg_pos_line_to_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.pos_sale;
begin
  if new.owner <> 'project_one' then return null; end if;   -- ของร้านเองไม่อยู่ในสมุดสต๊อกฝากขาย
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
-- Helper
-- ---------------------------------------------------------------------
-- เวลาสิ้นสุดของการปิดยอดรอบล่าสุดของร้าน (บิลก่อนหน้านี้ถูกนับเข้ารอบที่ปิดแล้ว)
create or replace function app.last_period_end(p_store_id uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(s.period_end) from public.retail_sales s join public.round_store r on r.id = s.round_store_id
  where r.store_id = p_store_id and s.status = 'closed'
$$;

-- ยอดค้างของลูกค้า (+ = ลูกค้ายังค้างร้าน)
create or replace function app.customer_balance(p_customer_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.customer_credit_entry where customer_id = p_customer_id
$$;

-- ตั้งหนี้บิลเชื่อ (เรียกจาก create_pos_sale หลังสร้างบิล)
create or replace function app.post_credit_sale(p_sale_id uuid, p_customer_id uuid, p_due_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.pos_sale;
  v_cust public.store_customer;
begin
  select * into v_sale from public.pos_sale where id = p_sale_id;
  if not found or v_sale.payment_method <> 'credit' or not app.is_my_store(v_sale.store_id) then
    raise exception 'บิลเชื่อไม่ถูกต้อง';
  end if;
  select * into v_cust from public.store_customer where id = p_customer_id;
  if not found or v_cust.store_id <> v_sale.store_id or v_cust.status <> 'active' then
    raise exception 'ไม่พบลูกค้าเงินเชื่อของร้านนี้';
  end if;
  if p_due_date is not null and p_due_date < app.today_bkk() then
    raise exception 'วันครบกำหนดต้องไม่ก่อนวันนี้';
  end if;
  insert into public.customer_credit_entry (store_id, customer_id, entry_type, amount, pos_sale_id, due_date, actor_type)
  values (v_sale.store_id, p_customer_id, 'credit_sale', v_sale.total_amount, p_sale_id, p_due_date, 'human');
end $$;

-- ---------------------------------------------------------------------
-- P3 บันทึกบิล (แทนฉบับเดิม) — รองรับของร้านเอง + ขายเชื่อ
-- p_lines = [{ "sku_id": uuid, "qty": int, "barcode": text|null }            ← ของ P1
--            { "store_item_id": uuid, "qty": int }                            ← ของร้านที่ลงทะเบียนไว้
--            { "item_name": text, "price": numeric, "qty": int }]             ← ของร้านแบบใส่ราคาเอง
-- ---------------------------------------------------------------------
drop function public.create_pos_sale(uuid, text, text, numeric, jsonb);

create function public.create_pos_sale(
  p_store_id        uuid,
  p_external_txn_id text,
  p_payment_method  text,
  p_cash_received   numeric,
  p_lines           jsonb,
  p_customer_id     uuid default null,
  p_due_date        date default null
)
returns table (sale_id uuid, total_amount numeric, change_amount numeric, created boolean)
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  v_sale   public.pos_sale;
  v_total  numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_line   record;
  v_price  public.store_price;
  v_item   public.store_item;
  v_cust   public.store_customer;
  v_id     uuid;
  v_items  jsonb;
begin
  if p_external_txn_id is null or length(p_external_txn_id) not between 8 and 64 then
    raise exception 'เลขที่บิลไม่ถูกต้อง';
  end if;

  select * into v_sale from public.pos_sale s
  where s.source_system = 'onemart_pos' and s.external_txn_id = p_external_txn_id;
  if found then
    return query select v_sale.id, v_sale.total_amount, v_sale.change_amount, false;
    return;
  end if;

  if p_payment_method not in ('cash', 'promptpay_demo', 'credit') then
    raise exception 'วิธีชำระเงินไม่ถูกต้อง';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'ไม่มีสินค้าในบิล';
  end if;

  -- รวมรายการซ้ำ: ของ P1 ตาม SKU · ของร้านตามรหัสสินค้า · ใส่ราคาเองตามชื่อ+ราคา
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_items from (
    select 'p1' as kind, (e ->> 'sku_id')::uuid as sku_id, null::uuid as store_item_id, null::text as item_name,
           null::numeric as price, sum((e ->> 'qty')::int)::int as qty, max(e ->> 'barcode') as barcode
    from jsonb_array_elements(p_lines) e where nullif(e ->> 'sku_id', '') is not null group by 2
    union all
    select 'si', null, (e ->> 'store_item_id')::uuid, null, null, sum((e ->> 'qty')::int)::int, max(e ->> 'barcode')
    from jsonb_array_elements(p_lines) e
    where nullif(e ->> 'sku_id', '') is null and nullif(e ->> 'store_item_id', '') is not null group by 3
    union all
    select 'adhoc', null, null, coalesce(nullif(trim(e ->> 'item_name'), ''), 'สินค้าอื่นของร้าน'),
           round((e ->> 'price')::numeric, 2), sum((e ->> 'qty')::int)::int, null
    from jsonb_array_elements(p_lines) e
    where nullif(e ->> 'sku_id', '') is null and nullif(e ->> 'store_item_id', '') is null group by 4, 5
  ) x;

  for v_line in select i ->> 'kind' as kind, (i ->> 'sku_id')::uuid as sku_id, (i ->> 'store_item_id')::uuid as store_item_id,
                       (i ->> 'price')::numeric as price, (i ->> 'qty')::int as qty
                from jsonb_array_elements(v_items) i loop
    if v_line.qty is null or v_line.qty <= 0 then raise exception 'รายการสินค้าไม่ถูกต้อง'; end if;
    if v_line.kind = 'p1' then
      v_price := app.current_store_price(p_store_id, v_line.sku_id);
      if v_price.id is null then raise exception 'ยังไม่ได้ตั้งราคาขายของสินค้านี้ในร้าน'; end if;
      v_total := v_total + v_line.qty * v_price.retail_price_per_unit;
    elsif v_line.kind = 'si' then
      select * into v_item from public.store_item where id = v_line.store_item_id and store_id = p_store_id and status = 'active';
      if not found then raise exception 'ไม่พบสินค้าของร้านรายการนี้'; end if;
      v_total := v_total + v_line.qty * v_item.retail_price;
    else
      if v_line.price is null or v_line.price <= 0 or v_line.price > 100000 then
        raise exception 'ราคาสินค้าของร้านไม่ถูกต้อง';
      end if;
      v_total := v_total + v_line.qty * v_line.price;
    end if;
  end loop;

  if p_payment_method = 'cash' then
    if p_cash_received is null or p_cash_received < v_total then
      raise exception 'รับเงินไม่พอ: ยอด % บาท', v_total;
    end if;
    v_change := p_cash_received - v_total;
  elsif p_payment_method = 'credit' then
    if p_customer_id is null then raise exception 'ขายเชื่อต้องเลือกลูกค้า'; end if;
    select * into v_cust from public.store_customer c where c.id = p_customer_id and c.store_id = p_store_id and c.status = 'active';
    if not found then raise exception 'ไม่พบลูกค้าเงินเชื่อของร้านนี้'; end if;
    if v_cust.credit_limit is not null and app.customer_balance(p_customer_id) + v_total > v_cust.credit_limit then
      raise exception 'เกินวงเงินเชื่อของลูกค้า (วงเงิน % · ค้างอยู่ %)', v_cust.credit_limit, app.customer_balance(p_customer_id);
    end if;
  end if;

  begin
    insert into public.pos_sale (store_id, external_txn_id, source_system, payment_method,
                                 total_amount, cash_received, change_amount)
    values (p_store_id, p_external_txn_id, 'onemart_pos', p_payment_method, v_total,
            case when p_payment_method = 'cash' then p_cash_received end, v_change)
    returning id into v_id;
  exception when unique_violation then
    select * into v_sale from public.pos_sale s
    where s.source_system = 'onemart_pos' and s.external_txn_id = p_external_txn_id;
    return query select v_sale.id, v_sale.total_amount, v_sale.change_amount, false;
    return;
  end;

  for v_line in select i ->> 'kind' as kind, (i ->> 'sku_id')::uuid as sku_id, (i ->> 'store_item_id')::uuid as store_item_id,
                       i ->> 'item_name' as item_name, (i ->> 'price')::numeric as price, (i ->> 'qty')::int as qty,
                       i ->> 'barcode' as barcode
                from jsonb_array_elements(v_items) i loop
    if v_line.kind = 'p1' then
      v_price := app.current_store_price(p_store_id, v_line.sku_id);
      insert into public.pos_sale_line (pos_sale_id, store_id, sku_id, barcode_scanned, qty_units,
                                        retail_price_per_unit, store_price_id, wholesale_per_unit, cost_per_unit)
      values (v_id, p_store_id, v_line.sku_id, v_line.barcode, v_line.qty,
              v_price.retail_price_per_unit, v_price.id, 0, 0);
    else
      insert into public.pos_sale_line (pos_sale_id, store_id, owner, store_item_id, item_name, barcode_scanned, qty_units,
                                        retail_price_per_unit, wholesale_per_unit, cost_per_unit)
      values (v_id, p_store_id, 'store', v_line.store_item_id, v_line.item_name, v_line.barcode, v_line.qty,
              coalesce(v_line.price, 0.01), 0, 0);
    end if;
  end loop;

  if p_payment_method = 'credit' then
    perform app.post_credit_sale(v_id, p_customer_id, p_due_date);
  end if;

  return query select v_id, v_total, v_change, true;
end $$;

revoke all on function public.create_pos_sale(uuid, text, text, numeric, jsonb, uuid, date) from public, anon;
grant execute on function public.create_pos_sale(uuid, text, text, numeric, jsonb, uuid, date) to authenticated;

-- ---------------------------------------------------------------------
-- ② ยกเลิกบิล — สร้างบิลกลับรายการ + คืนสต๊อก + กลับหนี้เชื่อ (บิลเดิมไม่ถูกแก้)
-- เจ้าของร้านเท่านั้น (ส่งเสริมทำแทนไม่ได้) · บิลที่อยู่ในรอบปิดยอดแล้ว → ฝ่ายบัญชีทำรายการกลับ (เฟสถัดไป)
-- ---------------------------------------------------------------------
create or replace function public.void_pos_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sale   public.pos_sale;
  v_id     uuid;
  v_credit public.customer_credit_entry;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into v_sale from public.pos_sale where id = p_sale_id for update;
  if not found or not app.is_my_store(v_sale.store_id) then
    raise exception 'ยกเลิกบิลได้เฉพาะเจ้าของร้านของบิลนี้';
  end if;
  if v_sale.reverses_id is not null or v_sale.status <> 'completed' then
    raise exception 'รายการนี้เป็นบิลยกเลิก';
  end if;
  if exists (select 1 from public.pos_sale where reverses_id = p_sale_id) then
    raise exception 'บิลนี้ถูกยกเลิกไปแล้ว';
  end if;
  if v_reason = '' then raise exception 'ยกเลิกบิลต้องระบุเหตุผล'; end if;
  if v_sale.sold_at <= coalesce(app.last_period_end(v_sale.store_id), '-infinity'::timestamptz) then
    raise exception 'บิลนี้อยู่ในรอบที่ปิดยอดแล้ว — แจ้งฝ่ายบัญชีทำรายการกลับ';
  end if;

  if v_sale.payment_method = 'credit' then
    select * into v_credit from public.customer_credit_entry where pos_sale_id = p_sale_id and entry_type = 'credit_sale';
    if found and app.customer_balance(v_credit.customer_id) < v_credit.amount then
      raise exception 'ลูกค้าชำระเงินเชื่อไปแล้วบางส่วน ยอดค้างน้อยกว่าบิลนี้ — ยกเลิกบิลไม่ได้';
    end if;
  end if;

  insert into public.pos_sale (store_id, channel_id, route, external_txn_id, source_system, sold_at, payment_method,
                               total_amount, cash_received, change_amount, status, reason, reverses_id, actor_type)
  values (v_sale.store_id, v_sale.channel_id, v_sale.route, 'VOID-' || v_sale.external_txn_id, v_sale.source_system, now(),
          v_sale.payment_method, v_sale.total_amount, v_sale.cash_received, v_sale.change_amount,
          'reversed', v_reason, p_sale_id, 'human')
  returning id into v_id;

  -- คืนสต๊อกฝากขาย: กลับรายการ sale_pos ทุกบรรทัดของบิล
  insert into public.stock_movement (store_id, owner, sku_id, round_store_id, movement_type, qty_units, unit_cost, unit_wholesale,
                                     source_table, source_id, occurred_at, route, channel_id, reason, reverses_id, actor_type, is_test)
  select m.store_id, m.owner, m.sku_id, app.active_round_store(m.store_id), 'reversal', -m.qty_units, m.unit_cost, m.unit_wholesale,
         'pos_sale', v_id, now(), m.route, m.channel_id, v_reason, m.id, 'human', m.is_test
  from public.stock_movement m
  join public.pos_sale_line l on l.id = m.source_id and m.source_table = 'pos_sale_line'
  where l.pos_sale_id = p_sale_id and m.movement_type = 'sale_pos';

  if v_credit.id is not null then
    insert into public.customer_credit_entry (store_id, customer_id, entry_type, amount, pos_sale_id, reason, reverses_id, actor_type)
    values (v_credit.store_id, v_credit.customer_id, 'reversal', -v_credit.amount, v_id, v_reason, v_credit.id, 'human');
  end if;

  return jsonb_build_object('void_id', v_id, 'amount', v_sale.total_amount);
end $$;

-- ---------------------------------------------------------------------
-- ③ P5 ร้านตั้งราคาขายเอง (มีผลทันที · ราคาเดิมถูกปิดโดย trigger Versioned)
-- ---------------------------------------------------------------------
create or replace function public.set_store_price(p_store_id uuid, p_sku_id uuid, p_price numeric)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cur public.store_price;
  v_id  uuid;
begin
  if not app.is_my_store(p_store_id) then
    raise exception 'ตั้งราคาได้เฉพาะเจ้าของร้าน (ฝ่ายส่งเสริมกรอกแทนได้แบบรอยืนยัน)';
  end if;
  if p_price is null or p_price <= 0 or p_price > 100000 then raise exception 'ราคาไม่ถูกต้อง'; end if;
  if not exists (select 1 from public.sku where id = p_sku_id and status = 'active') then
    raise exception 'ไม่พบสินค้า';
  end if;
  v_cur := app.current_store_price(p_store_id, p_sku_id);
  if v_cur.id is not null and v_cur.retail_price_per_unit = round(p_price, 2)
     and not exists (select 1 from public.store_price sp where sp.store_id = p_store_id and sp.sku_id = p_sku_id
                     and not sp.set_by_owner and sp.approved_at is null and sp.effective_to is null) then
    return jsonb_build_object('id', v_cur.id, 'changed', false);
  end if;
  insert into public.store_price (store_id, sku_id, retail_price_per_unit, set_by_owner, effective_from, created_by)
  values (p_store_id, p_sku_id, round(p_price, 2), true, current_date, app.my_user_id())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'changed', true);
end $$;

-- ---------------------------------------------------------------------
-- ⑤ รับชำระเงินเชื่อ (ทีละส่วนได้ · ไม่เกินยอดค้าง)
-- ---------------------------------------------------------------------
create or replace function public.record_credit_repayment(p_customer_id uuid, p_amount numeric, p_method text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cust public.store_customer;
  v_bal  numeric;
begin
  select * into v_cust from public.store_customer where id = p_customer_id;
  if not found or not app.is_my_store(v_cust.store_id) then
    raise exception 'รับชำระได้เฉพาะเจ้าของร้านของลูกค้ารายนี้';
  end if;
  if p_method not in ('cash', 'transfer') then raise exception 'วิธีรับชำระไม่ถูกต้อง'; end if;
  v_bal := app.customer_balance(p_customer_id);
  if p_amount is null or p_amount <= 0 then raise exception 'จำนวนเงินไม่ถูกต้อง'; end if;
  if round(p_amount, 2) > v_bal then raise exception 'รับชำระเกินยอดค้าง (ค้าง % บาท)', v_bal; end if;
  insert into public.customer_credit_entry (store_id, customer_id, entry_type, amount, method, actor_type)
  values (v_cust.store_id, p_customer_id, 'repayment', -round(p_amount, 2), p_method, 'human');
  return jsonb_build_object('balance', app.customer_balance(p_customer_id));
end $$;

-- ยอดเงินเชื่อรวมของร้าน (ไม่มีชื่อลูกค้า) — ฝ่าย P1/ส่งเสริมเห็นได้ตามร้านที่ดูแล (SD-05)
-- ค้างเกินกำหนด: ตัดชำระแบบบิลเก่าก่อน (FIFO) แล้วดูวันครบกำหนดของบิลที่ยังไม่ถูกตัด
create or replace function app.store_credit_totals(p_store_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with e as (
    select x.* from public.customer_credit_entry x where x.store_id = p_store_id
  ),
  sales as (
    select e.customer_id, e.amount, e.due_date, e.created_at,
           sum(e.amount) over (partition by e.customer_id order by e.created_at, e.id) as cum
    from e where e.entry_type = 'credit_sale' and not exists (select 1 from e r where r.reverses_id = e.id)
  ),
  paid as (
    select customer_id, -sum(amount) as paid from e where entry_type = 'repayment' group by 1
  ),
  open_sales as (
    select s.* from sales s left join paid p on p.customer_id = s.customer_id
    where s.cum > coalesce(p.paid, 0)
  ),
  per_customer as (
    select customer_id, sum(amount) as balance from e group by 1 having sum(amount) > 0
  ),
  bkk as (select (p_from)::timestamp at time zone 'Asia/Bangkok' as t0, (p_to + 1)::timestamp at time zone 'Asia/Bangkok' as t1)
  select case when app.can_see_store(p_store_id) then jsonb_build_object(
    'outstanding', (select coalesce(sum(balance), 0) from per_customer),
    'customers_owing', (select count(*) from per_customer),
    'overdue_customers', (select count(distinct customer_id) from open_sales where due_date < app.today_bkk()),
    'oldest_open_days', (select app.today_bkk() - min((created_at at time zone 'Asia/Bangkok')::date) from open_sales),
    'new_credit', (select coalesce(sum(s.amount), 0) from sales s, bkk where s.created_at >= bkk.t0 and s.created_at < bkk.t1),
    'repaid', (select coalesce(-sum(amount), 0) from e, bkk where e.entry_type = 'repayment' and e.created_at >= bkk.t0 and e.created_at < bkk.t1),
    'repaid_cash', (select coalesce(-sum(amount), 0) from e, bkk
                    where e.entry_type = 'repayment' and e.method = 'cash' and e.created_at >= bkk.t0 and e.created_at < bkk.t1)
  ) end
$$;

-- ลูกค้าเงินเชื่อของร้าน (เจ้าของร้านเท่านั้น — RLS ของ store_customer)
create or replace function public.credit_customers(p_store_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with e as (
    select x.* from public.customer_credit_entry x where x.store_id = p_store_id
  ),
  sales as (
    select e.customer_id, e.amount, e.due_date, e.created_at,
           sum(e.amount) over (partition by e.customer_id order by e.created_at, e.id) as cum
    from e where e.entry_type = 'credit_sale' and not exists (select 1 from e r where r.reverses_id = e.id)
  ),
  paid as (select customer_id, -sum(amount) as paid from e where entry_type = 'repayment' group by 1),
  open_sales as (
    select s.* from sales s left join paid p on p.customer_id = s.customer_id where s.cum > coalesce(p.paid, 0)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'nickname', c.nickname, 'phone', c.phone, 'credit_limit', c.credit_limit, 'note', c.note,
           'status', c.status,
           'balance', coalesce((select sum(amount) from e where e.customer_id = c.id), 0),
           'oldest_due', (select min(due_date) from open_sales o where o.customer_id = c.id),
           'oldest_open_at', (select min(created_at) from open_sales o where o.customer_id = c.id),
           'last_at', (select max(created_at) from e where e.customer_id = c.id),
           'entries', coalesce((select jsonb_agg(jsonb_build_object(
                          'id', x.id, 'entry_type', x.entry_type, 'amount', x.amount, 'due_date', x.due_date,
                          'method', x.method, 'created_at', x.created_at, 'reason', x.reason,
                          'bill_no', (select s.external_txn_id from public.pos_sale s where s.id = x.pos_sale_id))
                        order by x.created_at desc)
                        from (select * from e where e.customer_id = c.id order by created_at desc limit 20) x), '[]'::jsonb))
         order by coalesce((select sum(amount) from e where e.customer_id = c.id), 0) desc, c.nickname), '[]'::jsonb)
  from public.store_customer c
  where c.store_id = p_store_id
$$;

-- ---------------------------------------------------------------------
-- ① รายงานร้าน (ช่วงวันที่ตามเวลาไทย · ไม่เกิน 92 วัน)
-- บิลที่ถูกยกเลิกไม่นับในยอดขาย · แยกยอดของ P1 กับของร้านเอง · กำไรขั้นต้นของร้าน (ของ P1) = ขายปลีก − ราคาส่ง (บาท)
-- ---------------------------------------------------------------------
create or replace function public.store_report(p_store_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with bkk as (
    select (p_from)::timestamp at time zone 'Asia/Bangkok' as t0, (p_to + 1)::timestamp at time zone 'Asia/Bangkok' as t1
  ),
  bills as (
    select s.id, s.sold_at, s.payment_method, s.total_amount,
           exists (select 1 from public.pos_sale r where r.reverses_id = s.id) as voided
    from public.pos_sale s, bkk
    where s.store_id = p_store_id and s.reverses_id is null and s.status = 'completed'
      and s.sold_at >= bkk.t0 and s.sold_at < bkk.t1
  ),
  ok as (select * from bills where not voided),
  lines as (
    select l.*, s.sold_at, coalesce(p.name_th, l.item_name) as name, k.size_desc
    from public.pos_sale_line l join ok s on s.id = l.pos_sale_id
    left join public.sku k on k.id = l.sku_id left join public.product p on p.id = k.product_id
  )
  select case when app.can_see_store(p_store_id) and p_to >= p_from and p_to - p_from <= 92 then jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', (select jsonb_build_object(
                 'bills', count(*), 'sales', coalesce(sum(total_amount), 0),
                 'avg_bill', case when count(*) > 0 then round(sum(total_amount) / count(*), 2) else 0 end) from ok)
              || (select jsonb_build_object(
                 'units', coalesce(sum(qty_units), 0),
                 'p1_sales', coalesce(sum(line_total) filter (where owner = 'project_one'), 0),
                 'p1_units', coalesce(sum(qty_units) filter (where owner = 'project_one'), 0),
                 'p1_wholesale', coalesce(sum(round(qty_units * wholesale_per_unit, 2)) filter (where owner = 'project_one'), 0),
                 'own_sales', coalesce(sum(line_total) filter (where owner = 'store'), 0)) from lines),
    'voids', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(total_amount), 0)) from bills where voided),
    'methods', (select coalesce(jsonb_object_agg(payment_method, jsonb_build_object('bills', n, 'amount', a)), '{}'::jsonb)
                from (select payment_method, count(*) as n, sum(total_amount) as a from ok group by 1) x),
    'daily', (select jsonb_agg(jsonb_build_object('date', d.d, 'sales', coalesce(t.a, 0), 'bills', coalesce(t.n, 0),
                                                  'p1_sales', coalesce(t.p1, 0)) order by d.d)
              from (select gs::date as d from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') gs) d
              left join (select (o.sold_at at time zone 'Asia/Bangkok')::date as d, count(*) as n, sum(o.total_amount) as a,
                                sum((select coalesce(sum(l.line_total), 0) from public.pos_sale_line l
                                     where l.pos_sale_id = o.id and l.owner = 'project_one')) as p1
                         from ok o group by 1) t on t.d = d.d),
    'hourly', (select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'bills', n, 'sales', a) order by h), '[]'::jsonb)
               from (select extract(hour from sold_at at time zone 'Asia/Bangkok')::int as h, count(*) as n, sum(total_amount) as a
                     from ok group by 1) x),
    'top_items', (select coalesce(jsonb_agg(x order by x.sales desc, x.qty desc), '[]'::jsonb) from (
                    select owner, max(name) as name, max(size_desc) as size_desc, sum(qty_units)::int as qty, sum(line_total) as sales,
                           sum(line_total - round(qty_units * wholesale_per_unit, 2)) filter (where owner = 'project_one') as gross
                    from lines group by owner, coalesce(sku_id::text, store_item_id::text, item_name)
                    order by sum(line_total) desc limit 10) x),
    'credit', app.store_credit_totals(p_store_id, p_from, p_to),
    'day_closes', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', c.id, 'business_date', c.business_date, 'expected_cash', c.expected_cash, 'counted_cash', c.counted_cash,
                     'cash_diff', c.cash_diff, 'note', c.note, 'created_at', c.created_at) order by c.created_at desc), '[]'::jsonb)
                   from public.pos_day_close c where c.store_id = p_store_id and c.business_date between p_from and p_to)
  ) end
$$;

-- สรุปเงินสดของวัน (ใช้ทั้งหน้าปิดยอดและตอนบันทึก)
create or replace function public.day_cash_summary(p_store_id uuid, p_day date)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with r as (select public.store_report(p_store_id, p_day, p_day) as j)
  select case when r.j is not null then jsonb_build_object(
    'business_date', p_day,
    'cash_sales', coalesce((r.j #>> '{methods,cash,amount}')::numeric, 0),
    'promptpay_sales', coalesce((r.j #>> '{methods,promptpay_demo,amount}')::numeric, 0),
    'credit_sales', coalesce((r.j #>> '{methods,credit,amount}')::numeric, 0),
    'credit_repaid_cash', coalesce((r.j #>> '{credit,repaid_cash}')::numeric, 0),
    'credit_repaid_transfer', coalesce((r.j #>> '{credit,repaid}')::numeric, 0) - coalesce((r.j #>> '{credit,repaid_cash}')::numeric, 0),
    'totals', r.j -> 'totals', 'voids', r.j -> 'voids',
    'last_close', (select jsonb_build_object('opening_cash', c.opening_cash, 'counted_cash', c.counted_cash,
                                             'expected_cash', c.expected_cash, 'cash_diff', c.cash_diff, 'note', c.note,
                                             'created_at', c.created_at)
                   from public.pos_day_close c where c.store_id = p_store_id and c.business_date = p_day
                   order by c.created_at desc limit 1)
  ) end
  from r
$$;

-- ปิดยอดประจำวัน: เงินสดที่ควรมี = เงินทอนตั้งต้น + ขายเงินสด + รับชำระเชื่อเป็นเงินสด · ยอดไม่ตรงต้องมีหมายเหตุ
create or replace function public.close_pos_day(p_store_id uuid, p_opening_cash numeric, p_counted_cash numeric, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_day  date := app.today_bkk();
  v_sum  jsonb;
  v_exp  numeric(12, 2);
  v_id   uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not app.is_my_store(p_store_id) then raise exception 'ปิดยอดประจำวันได้เฉพาะเจ้าของร้าน'; end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'จำนวนเงินไม่ถูกต้อง';
  end if;
  v_sum := public.day_cash_summary(p_store_id, v_day);
  v_exp := round(p_opening_cash, 2) + (v_sum ->> 'cash_sales')::numeric + (v_sum ->> 'credit_repaid_cash')::numeric;
  if round(p_counted_cash, 2) <> v_exp and v_note is null then
    raise exception 'เงินสดไม่ตรงกับที่ควรมี (ควรมี % บาท) — ใส่หมายเหตุก่อนบันทึก', v_exp;
  end if;
  insert into public.pos_day_close (store_id, business_date, opening_cash, expected_cash, counted_cash, summary, note)
  values (p_store_id, v_day, round(p_opening_cash, 2), v_exp, round(p_counted_cash, 2), v_sum - 'last_close', v_note)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'expected_cash', v_exp, 'cash_diff', round(p_counted_cash, 2) - v_exp);
end $$;

-- บิลของวัน (P บิลขาย) — สถานะยกเลิก · ล็อกเมื่ออยู่ในรอบที่ปิดยอดแล้ว · ชื่อลูกค้าเห็นเฉพาะเจ้าของร้าน (RLS)
create or replace function public.store_bills(p_store_id uuid, p_day date)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with bkk as (
    select (p_day)::timestamp at time zone 'Asia/Bangkok' as t0, (p_day + 1)::timestamp at time zone 'Asia/Bangkok' as t1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'bill_no', s.external_txn_id, 'sold_at', s.sold_at, 'payment_method', s.payment_method,
           'total_amount', s.total_amount,
           'units', (select coalesce(sum(l.qty_units), 0) from public.pos_sale_line l where l.pos_sale_id = s.id),
           'own_amount', (select coalesce(sum(l.line_total), 0) from public.pos_sale_line l where l.pos_sale_id = s.id and l.owner = 'store'),
           'voided_at', v.created_at, 'void_reason', v.reason,
           'locked', s.sold_at <= coalesce(app.last_period_end(p_store_id), '-infinity'::timestamptz),
           'customer', (select c.nickname from public.customer_credit_entry e join public.store_customer c on c.id = e.customer_id
                        where e.pos_sale_id = s.id and e.entry_type = 'credit_sale'))
         order by s.sold_at desc), '[]'::jsonb)
  from public.pos_sale s
  cross join bkk
  left join public.pos_sale v on v.reverses_id = s.id
  where s.store_id = p_store_id and s.reverses_id is null and s.sold_at >= bkk.t0 and s.sold_at < bkk.t1
    and app.can_see_store(p_store_id)
$$;

-- P5 กระดานราคา: ราคาร้าน · ราคาแนะนำ · ราคาร้านสะดวกซื้อ · ราคาส่ง (รับเข้าล่าสุด) · ราคาที่ส่งเสริมกรอกแทน (รอยืนยัน)
create or replace function public.store_price_board(p_store_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'sku_id', k.id, 'sku_code', k.sku_code, 'name', p.name_th, 'size_desc', k.size_desc,
           'price', cp.retail_price_per_unit, 'price_since', cp.effective_from,
           'recommended', app.current_recommended_price(k.id),
           'convenience', (select r.price_per_unit from public.reference_price r
                           where r.sku_id = k.id and r.kind = 'seven_eleven' and r.reverses_id is null
                             and not exists (select 1 from public.reference_price r2 where r2.reverses_id = r.id)
                           order by r.observed_date desc, r.created_at desc limit 1),
           'wholesale', lr.unit_wholesale,
           'pending_price', (select sp.retail_price_per_unit from public.store_price sp
                             where sp.store_id = p_store_id and sp.sku_id = k.id and not sp.set_by_owner
                               and sp.approved_at is null and sp.effective_to is null
                             order by sp.created_at desc limit 1),
           'on_hand', (select coalesce(sum(m.qty_units), 0)::int from public.stock_movement m
                       where m.store_id = p_store_id and m.sku_id = k.id and m.owner = 'project_one'))
         order by k.sku_code), '[]'::jsonb)
  from public.sku k
  join public.product p on p.id = k.product_id
  left join public.v_store_price_current cp on cp.store_id = p_store_id and cp.sku_id = k.id
  left join lateral app.last_receipt_price(p_store_id, k.id) lr on true
  where k.status = 'active' and app.can_see_store(p_store_id)
    and (cp.id is not null or lr.unit_wholesale is not null)
$$;

-- ---------------------------------------------------------------------
-- แทนฟังก์ชันเดิม: นับเฉพาะของ P1 และไม่นับบิลที่ถูกยกเลิก
-- ---------------------------------------------------------------------
create or replace view public.v_best_seller_7d with (security_invoker = true) as
  select l.store_id, l.sku_id, sum(l.qty_units)::int as qty_7d
  from public.pos_sale_line l
  join public.pos_sale s on s.id = l.pos_sale_id
  where s.sold_at >= now() - interval '7 days' and s.status = 'completed' and s.reverses_id is null
    and l.owner = 'project_one'
    and not exists (select 1 from public.pos_sale r where r.reverses_id = s.id)
  group by l.store_id, l.sku_id;

-- B4 ปิดยอดรอบ: ยอดนำส่งนับเฉพาะของ P1 (SD-03)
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

  v_start := coalesce(app.last_period_end(v_rs.store_id), '-infinity'::timestamptz);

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
    and l.owner = 'project_one'
    and not exists (select 1 from public.pos_sale x where x.reverses_id = s.id)
    and s.sold_at > v_start and s.sold_at <= v_end
  group by l.sku_id, l.retail_price_per_unit, l.wholesale_per_unit, l.cost_per_unit;

  select coalesce(sum(retail_value), 0), coalesce(sum(wholesale_value), 0), coalesce(sum(cost_value), 0)
  into v_r, v_w, v_c from public.retail_sales_line where retail_sales_id = v_rsale;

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

-- P6/B2 สต๊อก: ยอดขายหักบิลที่ยกเลิก (reversal ของ sale_pos)
create or replace function public.store_stock(p_store_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with sold as (
    select m.sku_id, m.occurred_at, -m.qty_units as qty
    from public.stock_movement m
    where m.store_id = p_store_id and m.owner = 'project_one'
      and (m.movement_type = 'sale_pos' or (m.movement_type = 'reversal' and m.source_table = 'pos_sale'))
  ),
  mv as (
    select m.sku_id,
           sum(m.qty_units)::int as on_hand,
           max(m.occurred_at) filter (where m.movement_type = 'receipt') as last_receipt_at
    from public.stock_movement m
    where m.store_id = p_store_id and m.owner = 'project_one'
    group by m.sku_id
  ),
  agg as (
    select mv.*,
           coalesce((select sum(s.qty) from sold s where s.sku_id = mv.sku_id and s.occurred_at >= now() - interval '7 days'), 0)::int as sold_7d,
           coalesce((select sum(s.qty) from sold s where s.sku_id = mv.sku_id and s.occurred_at > mv.last_receipt_at), 0)::int as sold_since_receipt
    from mv
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'sku_id', k.id, 'sku_code', k.sku_code, 'name', p.name_th, 'size_desc', k.size_desc,
           'base_uom', k.base_uom, 'units_per_pack', k.units_per_pack,
           'on_hand', a.on_hand, 'sold_7d', greatest(a.sold_7d, 0), 'sold_since_receipt', greatest(a.sold_since_receipt, 0),
           'last_receipt_at', a.last_receipt_at,
           'unit_wholesale', (select x.unit_wholesale from app.last_receipt_price(p_store_id, k.id) x),
           'low', a.on_hand <= 0 or (a.sold_7d > 0 and a.on_hand < a.sold_7d))
         order by (a.on_hand <= 0 or (a.sold_7d > 0 and a.on_hand < a.sold_7d)) desc, k.sku_code), '[]'::jsonb)
  from agg a
  join public.sku k on k.id = a.sku_id
  join public.product p on p.id = k.product_id
  where app.can_see_store(p_store_id)
$$;

-- POS รอบ/นำส่ง: ยอดตั้งแต่ปิดยอดครั้งก่อน นับเฉพาะของ P1 และไม่นับบิลที่ยกเลิก
create or replace function public.store_cycle(p_store_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with last_close as (
    select coalesce(app.last_period_end(p_store_id), '-infinity'::timestamptz) as t
  ),
  open_sales as (
    select coalesce(sum(l.line_total), 0) as retail, coalesce(sum(round(l.qty_units * l.wholesale_per_unit, 2)), 0) as wholesale,
           count(distinct l.pos_sale_id) as bills
    from public.pos_sale_line l join public.pos_sale s on s.id = l.pos_sale_id, last_close
    where s.store_id = p_store_id and s.status = 'completed' and s.reverses_id is null and s.sold_at > last_close.t
      and l.owner = 'project_one'
      and not exists (select 1 from public.pos_sale x where x.reverses_id = s.id)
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

-- B1 ทีวี: ตัวเลข P1 เท่านั้น (SD-03) — ยอดบิล = ส่วนที่เป็นของ P1 · บิลที่มีแต่ของร้านเองไม่ขึ้นทีวี
create or replace function public.tv_summary()
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select ((now() at time zone 'Asia/Bangkok')::date)::timestamp at time zone 'Asia/Bangkok' as day_start,
           (((now() at time zone 'Asia/Bangkok')::date) - 6)::timestamp at time zone 'Asia/Bangkok' as week_start
  ),
  sales as (
    select * from (
      select s.id, s.store_id, s.sold_at, s.payment_method,
             (select coalesce(sum(l.line_total), 0) from public.pos_sale_line l
               where l.pos_sale_id = s.id and l.owner = 'project_one') as total_amount,
             (select coalesce(sum(l.qty_units), 0) from public.pos_sale_line l
               where l.pos_sale_id = s.id and l.owner = 'project_one') as units
      from public.pos_sale s, bounds b
      where s.status = 'completed' and s.reverses_id is null and s.sold_at >= b.week_start
        and not exists (select 1 from public.pos_sale r where r.reverses_id = s.id)
    ) q where q.total_amount > 0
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
      'retail_total', (select coalesce(sum(total_amount), 0) from sales),
      'bill_count',   (select count(*) from sales),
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
        select s.id, s.store_id, s.sold_at, s.total_amount, s.payment_method, st.name as store_name, s.units
        from sales s join public.store st on st.id = s.store_id
        order by s.sold_at desc limit 12
      ) f
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.store_item            enable row level security;
alter table public.store_customer        enable row level security;
alter table public.customer_credit_entry enable row level security;
alter table public.pos_day_close         enable row level security;

-- ของร้านเอง: ฝ่ายที่ดูแลร้านเห็นได้ · เจ้าของร้านเพิ่ม/แก้ได้เฉพาะร้านตน
create policy store_item_read on public.store_item for select to authenticated using (app.can_see_store(store_id));
create policy store_item_owner_ins on public.store_item for insert to authenticated
  with check (app.is_my_store(store_id) and created_by = app.my_user_id());
create policy store_item_owner_upd on public.store_item for update to authenticated
  using (app.is_my_store(store_id)) with check (app.is_my_store(store_id));

-- ลูกหนี้: เจ้าของร้านเท่านั้น (P1/ส่งเสริมเห็นยอดรวมผ่าน app.store_credit_totals)
create policy store_customer_owner_read on public.store_customer for select to authenticated using (app.is_my_store(store_id));
create policy store_customer_owner_ins on public.store_customer for insert to authenticated
  with check (app.is_my_store(store_id) and created_by = app.my_user_id());
create policy store_customer_owner_upd on public.store_customer for update to authenticated
  using (app.is_my_store(store_id)) with check (app.is_my_store(store_id));
create policy customer_credit_entry_owner_read on public.customer_credit_entry for select to authenticated
  using (app.is_my_store(store_id));

create policy pos_day_close_read on public.pos_day_close for select to authenticated using (app.can_see_store(store_id));

revoke all on public.store_item, public.store_customer, public.customer_credit_entry, public.pos_day_close from anon;

revoke all on function public.void_pos_sale(uuid, text) from public, anon;
revoke all on function public.set_store_price(uuid, uuid, numeric) from public, anon;
revoke all on function public.record_credit_repayment(uuid, numeric, text) from public, anon;
revoke all on function public.credit_customers(uuid) from public, anon;
revoke all on function public.store_report(uuid, date, date) from public, anon;
revoke all on function public.day_cash_summary(uuid, date) from public, anon;
revoke all on function public.close_pos_day(uuid, numeric, numeric, text) from public, anon;
revoke all on function public.store_bills(uuid, date) from public, anon;
revoke all on function public.store_price_board(uuid) from public, anon;
grant execute on function public.void_pos_sale(uuid, text) to authenticated;
grant execute on function public.set_store_price(uuid, uuid, numeric) to authenticated;
grant execute on function public.record_credit_repayment(uuid, numeric, text) to authenticated;
grant execute on function public.credit_customers(uuid) to authenticated;
grant execute on function public.store_report(uuid, date, date) to authenticated;
grant execute on function public.day_cash_summary(uuid, date) to authenticated;
grant execute on function public.close_pos_day(uuid, numeric, numeric, text) to authenticated;
grant execute on function public.store_bills(uuid, date) to authenticated;
grant execute on function public.store_price_board(uuid) to authenticated;
