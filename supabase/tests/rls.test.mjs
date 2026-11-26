// ทดสอบ Migration + RLS บน PGlite (Postgres ในหน่วยความจำ · จำลอง auth ของ Supabase · ไม่ต้องใช้ Docker)
// รัน: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const migDir = process.argv[2] ?? fileURLToPath(new URL("../migrations", import.meta.url));
const db = new PGlite();

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  create publication supabase_realtime;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`);

process.on("unhandledRejection", (e) => { console.log("ERROR:", e.message, e.where ?? ""); process.exit(2); });
for (const f of readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(join(migDir, f), "utf8"));
  console.log("✓ migration", f);
}

// ---- seed (superuser = ข้ามการตรวจ RLS เหมือน service role) ----
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}'),('${U(5)}');
  insert into app_user (id, auth_user_id, full_name, role, created_by) values ('${U(1)}','${U(1)}','ผู้ดูแล','admin','${U(1)}');
  insert into app_user (id, auth_user_id, full_name, role, created_by) values
    ('${U(2)}','${U(2)}','เจ้าของร้าน A','store_owner','${U(1)}'),
    ('${U(3)}','${U(3)}','เจ้าของร้าน B','store_owner','${U(1)}'),
    ('${U(4)}','${U(4)}','ส่งเสริม 1','promoter','${U(1)}'),
    ('${U(5)}','${U(5)}','ผู้จัดการ 1','promoter_manager','${U(1)}');
  insert into province (id, code, name_th, created_by) values ('${U(1)}','PV-X','จังหวัดตัวอย่าง','${U(1)}');
  insert into team (id, province_id, code, name, created_by) values ('${U(1)}','${U(1)}','T-1','ทีมตัวอย่าง 1','${U(1)}');
  insert into store (id, team_id, province_id, code, name, owner_user_id, owner_name, created_by, lifecycle_status) values
    ('a0000000-0000-0000-0000-00000000000a','${U(1)}','${U(1)}','S-A','ร้านตัวอย่าง A','${U(2)}','เจ้าของ A','${U(1)}','opened'),
    ('b0000000-0000-0000-0000-00000000000b','${U(1)}','${U(1)}','S-B','ร้านตัวอย่าง B','${U(3)}','เจ้าของ B','${U(1)}','surveyed');
  insert into store_assignment (store_id, promoter_user_id, manager_user_id, effective_from, created_by) values
    ('a0000000-0000-0000-0000-00000000000a','${U(4)}','${U(5)}', current_date - 30, '${U(1)}');
  insert into product (id, name_th, created_by) values ('${U(1)}','น้ำดื่มตัวอย่าง','${U(1)}');
  insert into sku (id, product_id, sku_code, size_desc, base_uom, pack_uom, units_per_pack, created_by)
    values ('${U(1)}','${U(1)}','SKU-1','600 มล.','ขวด','แพ็ก',12,'${U(1)}');
  insert into barcode (sku_id, barcode, level, units_per_level, created_by) values ('${U(1)}','8850000000001','unit',1,'${U(1)}');
  insert into wholesale_price (sku_id, price_per_unit, effective_from, created_by) values ('${U(1)}', 5.5, current_date - 30, '${U(1)}');
  insert into reference_price (sku_id, kind, price_per_unit, observed_date, created_by) values ('${U(1)}','recommended',7,current_date,'${U(1)}');
  insert into store_price (store_id, sku_id, retail_price_per_unit, set_by_owner, effective_from, created_by) values
    ('a0000000-0000-0000-0000-00000000000a','${U(1)}',7,true,current_date - 30,'${U(2)}');
  insert into stock_movement (store_id, sku_id, movement_type, qty_units, unit_cost, unit_wholesale, source_table, source_id, occurred_at, created_by)
    values ('a0000000-0000-0000-0000-00000000000a','${U(1)}','receipt',24,4.8,5.5,'seed',gen_random_uuid(),now() - interval '1 day','${U(1)}');
`);
console.log("✓ seed");

const A = "a0000000-0000-0000-0000-00000000000a";
const B = "b0000000-0000-0000-0000-00000000000b";
let pass = 0, fail = 0;

async function as(userN, sql) {
  await db.exec("reset role");
  if (userN === "anon") await db.exec(`set role anon; select set_config('request.jwt.claim.sub','',false);`);
  else if (userN) await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${U(userN)}',false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role"); }
}
function check(name, ok) {
  if (ok) { console.log("PASS", name); pass++; } else { console.log("FAIL", name); fail++; }
}
async function expectOk(name, fn) {
  try { const r = await fn(); console.log("PASS", name); pass++; return r; }
  catch (e) { console.log("FAIL", name, "→", e.message); fail++; }
}
async function expectErr(name, fn) {
  try { await fn(); console.log("FAIL", name, "→ ไม่ถูกปฏิเสธ"); fail++; }
  catch (e) { console.log("PASS", name, "→", e.message.slice(0, 90)); pass++; }
}
const sale = (store, ext) => `insert into pos_sale (store_id, external_txn_id, payment_method, total_amount, cash_received, change_amount)
  values ('${store}','${ext}','cash',14,20,6) returning id`;

// 1. เจ้าของร้าน A ขายร้านตนเอง
const r1 = await expectOk("เจ้าของ A สร้างบิลร้าน A", () => as(2, sale(A, "dev-1")));
const saleId = r1?.rows[0].id;
await expectOk("เจ้าของ A เพิ่มบรรทัดบิล (ราคาเติมโดย trigger)", () =>
  as(2, `insert into pos_sale_line (pos_sale_id, store_id, sku_id, qty_units, retail_price_per_unit, store_price_id, wholesale_per_unit, cost_per_unit)
         values ('${saleId}', '${A}', '${U(1)}', 2, 0, '${U(9)}', 0, 0)`));
const line = (await db.query(`select retail_price_per_unit, recommended_price_per_unit, wholesale_per_unit, line_total, is_test from pos_sale_line`)).rows[0];
console.log("   บรรทัด:", line);
check("บรรทัดบิลเก็บ snapshot ราคา + is_test", (line?.retail_price_per_unit == 7 && line?.line_total == 14 && line?.is_test));
const soh = (await db.query(`select qty_on_hand from v_stock_on_hand where store_id='${A}'`)).rows[0];
console.log("   สต๊อกคงเหลือ A:", soh);
check("ขาย 2 ชิ้น สต๊อกลดจาก 24 เป็น 22", soh?.qty_on_hand === 22);

// 2–3. ห้ามข้ามร้าน / ฝ่ายส่งเสริมห้ามสร้างบิล
await expectErr("เจ้าของ A สร้างบิลร้าน B", () => as(2, sale(B, "dev-2")));
await expectErr("ฝ่ายส่งเสริมสร้างบิล", () => as(4, sale(A, "dev-3")));
await expectErr("external_txn_id ซ้ำ", () => as(2, sale(A, "dev-1")));

// 4–5. Append-only แม้ superuser
await expectErr("แก้บิล (superuser)", () => db.query(`update pos_sale set total_amount = 0`));
await expectErr("ลบสต๊อก (superuser)", () => db.query(`delete from stock_movement`));
await expectErr("ลบ audit_log (superuser)", () => db.query(`delete from audit_log`));

// 6–7. ราคาแบบ Version
await expectOk("เจ้าของ A ตั้งราคาใหม่ 8 บาท", () =>
  as(2, `insert into store_price (store_id, sku_id, retail_price_per_unit, set_by_owner, effective_from) values ('${A}','${U(1)}',8,true,current_date)`));
const cur = (await db.query(`select retail_price_per_unit from v_store_price_current where store_id='${A}'`)).rows;
console.log("   ราคาปัจจุบัน:", cur);
check("ราคาปัจจุบันเป็น 8 บาท", cur.length === 1 && cur[0].retail_price_per_unit == 8);
const closed = (await db.query(`select count(*)::int n from store_price where effective_to is not null`)).rows[0].n;
check("ราคาเดิมถูกปิด effective_to", closed === 1);
await expectErr("แก้ราคาทับ (superuser)", () => db.query(`update store_price set retail_price_per_unit = 1`));
await expectErr("ส่งเสริมตั้งราคาแบบ set_by_owner", () =>
  as(4, `insert into store_price (store_id, sku_id, retail_price_per_unit, set_by_owner, effective_from) values ('${A}','${U(1)}',9,true,current_date)`));
await expectOk("ส่งเสริมกรอกราคาแทน (รอยืนยัน)", () =>
  as(4, `insert into store_price (store_id, sku_id, retail_price_per_unit, set_by_owner, effective_from) values ('${A}','${U(1)}',9,false,current_date)`));
const cur2 = (await db.query(`select retail_price_per_unit from v_store_price_current where store_id='${A}'`)).rows[0];
check("ราคารอยืนยันยังไม่มีผล", cur2?.retail_price_per_unit == 8);

// 8–9. การมองเห็น
const seeB = await as(3, `select count(*)::int n from pos_sale`);
check("เจ้าของ B ไม่เห็นบิลร้าน A", seeB.rows[0].n === 0);
const seeP = await as(4, `select count(*)::int n from pos_sale`);
check("ส่งเสริมเห็นบิลร้านที่ดูแล", seeP.rows[0].n === 1);
await expectErr("anon อ่าน pos_sale", () => as("anon", `select * from pos_sale`));
const auditOwner = await as(2, `select count(*)::int n from audit_log`);
check("เจ้าของร้านอ่าน audit_log ไม่ได้", auditOwner.rows[0].n === 0);

// 10–11. is_test + audit
const nt = (await db.query(`select (select count(*) from pos_sale where not is_test) + (select count(*) from stock_movement where not is_test) + (select count(*) from store where not is_test) as n`)).rows[0].n;
check("is_test = true ทุกแถว", Number(nt) === 0);
const au = (await db.query(`select table_name, action, count(*)::int n from audit_log group by 1,2 order by 1,2`)).rows;
console.log("   audit_log:", au.map((r) => `${r.table_name}:${r.action}=${r.n}`).join(" "));
check("audit_log บันทึกการปิดราคา", au.some((r) => r.table_name === "store_price" && r.action === "update"));

// 12–13. วันที่ 3: รายชื่อร้านหน้า P1 · สินค้าขายดี
const loginStores = await as("anon", `select * from pos_login_stores()`);
check("anon เห็นรายชื่อร้านที่เปิดแล้วเท่านั้น (รหัส+ชื่อ)",
  loginStores.rows.length === 1 && loginStores.rows[0].code === "S-A" && Object.keys(loginStores.rows[0]).join() === "code,name");
const best = await as(2, `select store_id, qty_7d from v_best_seller_7d`);
check("สินค้าขายดีของร้าน A = 2 ชิ้น", best.rows.length === 1 && best.rows[0].qty_7d === 2);
const bestB = await as(3, `select count(*)::int n from v_best_seller_7d`);
check("เจ้าของ B ไม่เห็นสินค้าขายดีของร้าน A", bestB.rows[0].n === 0);
await expectErr("anon อ่าน v_best_seller_7d", () => as("anon", `select * from v_best_seller_7d`));

// 14–19. วันที่ 4: create_pos_sale (ราคาปัจจุบันร้าน A = 8 บาท · สต๊อก 22)
const rpc = (ext, method, cash, lines) =>
  `select * from create_pos_sale('${A}', '${ext}', '${method}', ${cash}, '${JSON.stringify(lines)}'::jsonb)`;
const L3 = [{ sku_id: U(1), qty: 2, barcode: "8850000000001" }, { sku_id: U(1), qty: 1 }]; // รวม SKU ซ้ำ = 3 ชิ้น
const r14 = await expectOk("เจ้าของ A บันทึกบิลผ่าน RPC", () => as(2, rpc("S-A-TEST-0001", "cash", 50, L3)));
const s14 = r14?.rows[0];
check("ยอดคิดจากราคาในฐานข้อมูล 3 × 8 = 24 · ทอน 26", Number(s14?.total_amount) === 24 && Number(s14?.change_amount) === 26 && s14?.created === true);
const soh14 = (await db.query(`select qty_on_hand from v_stock_on_hand where store_id='${A}'`)).rows[0];
check("สต๊อกลดจาก 22 เป็น 19", soh14?.qty_on_hand === 19);
const r15 = await expectOk("ส่งเลขบิลเดิมซ้ำ", () => as(2, rpc("S-A-TEST-0001", "cash", 50, L3)));
check("ส่งซ้ำได้บิลเดิม ไม่สร้างใหม่", r15?.rows[0].sale_id === s14?.sale_id && r15?.rows[0].created === false);
const nSales = (await db.query(`select count(*)::int n from pos_sale where external_txn_id = 'S-A-TEST-0001'`)).rows[0].n;
check("มีบิลเลขนี้ใบเดียว", nSales === 1);
await expectErr("เงินสดไม่พอถูกปฏิเสธ", () => as(2, rpc("S-A-TEST-0002", "cash", 10, L3)));
await expectOk("PromptPay ตัวอย่าง ไม่ต้องใส่เงินรับ", () => as(2, rpc("S-A-TEST-0003", "promptpay_demo", "null", [{ sku_id: U(1), qty: 1 }])));
await expectErr("ฝ่ายส่งเสริมบันทึกบิลผ่าน RPC ไม่ได้", () => as(4, rpc("S-A-TEST-0004", "cash", 50, L3)));
await expectErr("เจ้าของ B บันทึกบิลร้าน A ไม่ได้", () => as(3, rpc("S-A-TEST-0005", "cash", 50, L3)));
await expectErr("บิลไม่มีสินค้าถูกปฏิเสธ", () => as(2, rpc("S-A-TEST-0006", "cash", 50, [])));
await expectErr("anon เรียก RPC ไม่ได้", () => as("anon", rpc("S-A-TEST-0007", "cash", 50, L3)));

// 20–24. B1 ทีวี: tv_summary() ใช้ RLS ของผู้เรียก
await db.exec(`insert into auth.users values ('${U(6)}');
  insert into app_user (id, auth_user_id, full_name, role, created_by) values ('${U(6)}','${U(6)}','ผู้บริหาร','executive','${U(1)}');`);
const all = (await db.query(`select count(*)::int n, sum(total_amount)::numeric t from pos_sale`)).rows[0];
const tvExec = (await as(6, `select tv_summary() j`)).rows[0].j;
check("ผู้บริหารเห็นยอดวันนี้ครบทุกบิล",
  tvExec.today.bill_count === all.n && Number(tvExec.today.retail_total) === Number(all.t) && tvExec.feed.length === all.n);
check("ส่งเข้าร้าน 7 วัน = 24 × 5.5 = 132 · วันนี้ = 0",
  Number(tvExec.week.delivered_wholesale) === 132 && Number(tvExec.today.delivered_wholesale) === 0);
check("รายชื่อร้านบนทีวีเฉพาะร้านที่เปิดแล้ว", tvExec.stores.length === 1 && tvExec.stores[0].bills_today === all.n);
const tvB = (await as(3, `select tv_summary() j`)).rows[0].j;
check("เจ้าของ B เรียก tv_summary ไม่เห็นยอดร้าน A", tvB.today.bill_count === 0 && tvB.feed.length === 0);
await expectErr("anon เรียก tv_summary ไม่ได้", () => as("anon", `select tv_summary()`));

// 25–. Sales Demo เฟส 1: วงจรฝากขาย (ส่ง → ตรวจรับ → นับ → ปิดยอด → นำส่ง → ยืนยันรับเงิน)
await db.exec(`insert into auth.users values ('${U(7)}');
  insert into app_user (id, auth_user_id, full_name, role, created_by) values ('${U(7)}','${U(7)}','บัญชี','accounting','${U(1)}');`);
const sohA = async () => (await db.query(`select qty_on_hand from v_stock_on_hand where store_id='${A}'`)).rows[0].qty_on_hand;
const before = await sohA();
const ship = (n) => `select create_shipment('${A}', 'refill', '[{"sku_id":"${U(1)}","qty":12}]'::jsonb) id`;
await expectErr("ส่งเสริมสร้างรอบส่งของไม่ได้", () => as(4, ship()));
await expectErr("เจ้าของร้านสร้างรอบส่งของไม่ได้", () => as(2, ship()));
await expectErr("ส่งของให้ร้านที่ยังไม่เปิดไม่ได้", () =>
  as(1, `select create_shipment('${B}', 'refill', '[{"sku_id":"${U(1)}","qty":12}]'::jsonb)`));
const shipId = (await expectOk("ผู้ดูแลสร้างรอบส่งของ 12 ชิ้น", () => as(1, ship())))?.rows[0].id;
const cyc = (await as(2, `select store_cycle('${A}') j`)).rows[0].j;
const pend = cyc.pending_shipments[0];
check("POS เห็นรายการรอตรวจรับ 1 รายการ 12 ชิ้น", cyc.pending_shipments.length === 1 && pend?.lines[0].qty === 12);
const cycB = (await as(3, `select store_cycle('${A}') j`)).rows[0].j;
check("เจ้าของ B ไม่เห็นรอบของร้าน A", cycB === null);
const rcv = (lines, reason) =>
  `select receive_shipment('${shipId}', '${JSON.stringify(lines)}'::jsonb, ${reason ? `'${reason}'` : "null"}) j`;
const lid = pend?.lines[0].line_id;
await expectErr("ส่งเสริมตรวจรับแทนไม่ได้", () => as(4, rcv([{ line_id: lid, received: 12, rejected: 0 }])));
await expectErr("เจ้าของ B ตรวจรับของร้าน A ไม่ได้", () => as(3, rcv([{ line_id: lid, received: 12, rejected: 0 }])));
await expectErr("รับ + ไม่รับ ไม่เท่าจำนวนส่ง", () => as(2, rcv([{ line_id: lid, received: 11, rejected: 0 }])));
await expectErr("ไม่รับบางส่วนต้องมีเหตุผล", () => as(2, rcv([{ line_id: lid, received: 10, rejected: 2 }])));
await expectOk("เจ้าของ A รับ 10 ไม่รับ 2 (ชำรุด)", () => as(2, rcv([{ line_id: lid, received: 10, rejected: 2 }], "กล่องบุบ 2 ชิ้น")));
check("สต๊อกเพิ่ม 10 ชิ้น", (await sohA()) === before + 10);
const sh = (await db.query(`select status, wholesale_value_total, approved_by from shipment where id='${shipId}'`)).rows[0];
check("สถานะรับบางส่วน · มูลค่าราคาส่ง 10 × 5.5 = 55", sh.status === "partially_received" && Number(sh.wholesale_value_total) === 55 && sh.approved_by === U(2));
await expectErr("ตรวจรับซ้ำไม่ได้", () => as(2, rcv([{ line_id: lid, received: 12, rejected: 0 }])));

const book = await sohA();
const cnt = (counted, reason) =>
  `select submit_stock_count('${A}', 'close', '${JSON.stringify([{ sku_id: U(1), counted, reason }])}'::jsonb) j`;
await expectErr("ส่งเสริมนับแทนเจ้าของไม่ได้ (เฟสนี้)", () => as(4, cnt(book - 3, "lost")));
await expectErr("นับขาดต้องเลือกเหตุผล", () => as(2, cnt(book - 3)));
const cr = (await expectOk("เจ้าของ A นับขาด 3 ชิ้น (สูญหาย)", () => as(2, cnt(book - 3, "lost"))))?.rows[0].j;
check("ตั้งหนี้ของหาย 3 × 5.5 = 16.5 (PL2-06)", Number(cr?.damage_loss_due) === 16.5);
check("สต๊อกตามระบบลด 3", (await sohA()) === book - 3);
const stockRows = (await as(2, `select store_stock('${A}') j`)).rows[0].j;
check("P6 สต๊อกราย SKU ตรงกับระบบ", stockRows.length === 1 && stockRows[0].on_hand === book - 3);
const ex = (await as(2, `select submit_stock_count('${A}', 'daily', '${JSON.stringify([{ sku_id: U(1), counted: book - 4, reason: "expired" }])}'::jsonb) j`)).rows[0].j;
check("หมดอายุบันทึกสต๊อกแต่ไม่ตั้งหนี้ (รอ N-01)", Number(ex.damage_loss_due) === 0 && (await sohA()) === book - 4);

const rsId = (await db.query(`select id from round_store where store_id='${A}' and status = 'counting'`)).rows[0]?.id;
check("รอบของร้าน A อยู่สถานะกำลังนับ", Boolean(rsId));
await expectErr("เจ้าของร้านปิดยอดเองไม่ได้", () => as(2, `select close_round_store('${rsId}')`));
await expectErr("ส่งเสริมปิดยอดไม่ได้", () => as(4, `select close_round_store('${rsId}')`));
const posAll = (await db.query(`select sum(l.line_total)::numeric r, sum(l.qty_units)::int q from pos_sale_line l where store_id='${A}'`)).rows[0];
const cl = (await expectOk("บัญชีปิดยอดรอบจากบิล POS", () => as(7, `select close_round_store('${rsId}') j`)))?.rows[0].j;
console.log("   ปิดยอด:", cl);
check("ยอดขายปลีกตรงกับบิล POS ทุกสตางค์", Number(cl?.retail_total) === Number(posAll.r));
check("ยอดขายส่ง = จำนวนขาย × 5.5", Number(cl?.wholesale_total) === posAll.q * 5.5);
const due = posAll.q * 5.5 + 16.5;
check("ยอดต้องนำส่ง = ขายส่ง + ของหาย", Number(cl?.balance) === due);
await expectErr("ปิดยอดซ้ำไม่ได้", () => as(7, `select close_round_store('${rsId}')`));

const pay = (amt) => `select submit_store_payment('${rsId}', ${amt}, 'promptpay') id`;
await expectErr("ส่งเสริมแจ้งนำส่งแทนไม่ได้", () => as(4, pay(due)));
await expectErr("แจ้งนำส่งเกินยอดคงค้างไม่ได้", () => as(2, pay(due + 10)));
const payId = (await expectOk("เจ้าของ A แจ้งนำส่งเต็มจำนวน", () => as(2, pay(due))))?.rows[0].id;
await expectErr("แจ้งซ้ำจนเกินยอด (มีรายการรอยืนยัน)", () => as(2, pay(1)));
await expectErr("เจ้าของร้านยืนยันรับเงินเองไม่ได้", () => as(2, `select review_store_payment('${payId}', true)`));
await expectErr("ผู้จัดการยืนยันรับเงินไม่ได้", () => as(5, `select review_store_payment('${payId}', true)`));
await expectErr("ปฏิเสธต้องมีเหตุผล", () => as(7, `select review_store_payment('${payId}', false)`));
await expectOk("บัญชียืนยันรับเงิน", () => as(7, `select review_store_payment('${payId}', true) j`));
const rsAfter = (await db.query(`select status, paid_at from round_store where id='${rsId}'`)).rows[0];
check("ชำระครบ → รอบเป็น paid", rsAfter.status === "paid" && rsAfter.paid_at !== null);
const tv2 = (await as(6, `select tv_summary() j`)).rows[0].j;
check("ทีวี: เงินรับจริงวันนี้ = ยอดที่ยืนยัน", Number(tv2.today.cash_received) === due);
await expectErr("แก้ลูกหนี้ร้าน (superuser) ไม่ได้", () => db.query(`update store_receivable set amount = 0`));
await expectErr("ลบรายการนำส่ง (superuser) ไม่ได้", () => db.query(`delete from store_payment`));
await expectErr("anon อ่าน store_payment", () => as("anon", `select * from store_payment`));
const ov = (await as(7, `select admin_overview() j`)).rows[0].j;
check("หลังบ้าน: ภาพรวมเห็นร้านที่เปิด + รอบ + การส่ง + การชำระ",
  ov.stores.length === 1 && ov.shipments.length === 1 && ov.payments.length === 1 && ov.rounds.length >= 1);
const ovOwner = (await as(3, `select admin_overview() j`)).rows[0].j;
check("เจ้าของ B เรียกภาพรวมไม่เห็นร้าน A", ovOwner.stores.length === 0 && ovOwner.payments.length === 0);
const nt2 = (await db.query(`select (select count(*) from shipment where not is_test) + (select count(*) from store_receivable where not is_test)
  + (select count(*) from store_payment where not is_test) + (select count(*) from retail_sales where not is_test) as n`)).rows[0].n;
check("is_test = true ทุกแถวในตารางชุด 2", Number(nt2) === 0);
// รอบใหม่หลังปิด: ขายต่อ → ส่งของรอบถัดไปสร้าง round_store ใหม่ (สั่งซ้ำ)
await expectOk("ส่งของรอบถัดไปหลังปิดยอด", () => as(1, ship()));
const reorder = (await db.query(`select count(*)::int n, bool_or(is_reorder) r from round_store where store_id='${A}'`)).rows[0];
check("รอบใหม่ถูกสร้างและติดธงสั่งซ้ำ", reorder.n === 2 && reorder.r === true);

// ===================== เฟส 2 · งานหน้าร้าน (Migration ชุด 3) =====================
const q1 = async (u, sql) => (await as(u, sql)).rows[0];
// P5 ราคาของร้าน
await expectErr("ส่งเสริมตั้งราคาแทนแบบมีผลทันทีไม่ได้", () => as(4, `select set_store_price('${A}','${U(1)}',9)`));
await expectOk("เจ้าของ A ตั้งราคา 9 บาท (P5)", () => as(2, `select set_store_price('${A}','${U(1)}',9)`));
const board = (await q1(2, `select store_price_board('${A}') j`)).j;
check("กระดานราคา: ราคาร้าน 9 · ราคาแนะนำ 7 · ราคาส่ง 5.5", board.length === 1 && Number(board[0].price) === 9
  && Number(board[0].recommended) === 7 && Number(board[0].wholesale) === 5.5);

// SD-03 ของร้านเอง
await expectErr("ลงทะเบียนของร้านด้วยบาร์โค้ด P1 ไม่ได้", () =>
  as(2, `insert into store_item (store_id, name, barcode, retail_price) values ('${A}','ของชน','8850000000001',5)`));
await expectErr("ส่งเสริมเพิ่มของร้านแทนไม่ได้", () =>
  as(4, `insert into store_item (store_id, name, retail_price) values ('${A}','ไข่ไก่',5)`));
const itemId = (await expectOk("เจ้าของ A เพิ่มของร้าน 'ไข่ไก่' 5 บาท", () =>
  as(2, `insert into store_item (store_id, name, barcode, retail_price) values ('${A}','ไข่ไก่','2000000000001',5) returning id`)))?.rows[0].id;
const tvBefore = Number((await q1(6, `select tv_summary() j`)).j.today.retail_total);
const stockBefore = await sohA();
const mkSale = (ext, method, lines, cash = "null", cust = null) =>
  `select * from create_pos_sale('${A}','${ext}','${method}',${cash},'${JSON.stringify(lines)}'::jsonb${cust ? `, '${cust}'` : ""})`;
const mixed = await q1(2, mkSale("p2-mixed-01", "cash",
  [{ sku_id: U(1), qty: 2 }, { store_item_id: itemId, qty: 3 }, { item_name: "ผักบุ้ง", price: 10, qty: 1 }], 100));
check("บิลผสม: 2×9 + 3×5 + 10 = 43 · ทอน 57", Number(mixed?.total_amount) === 43 && Number(mixed?.change_amount) === 57);
check("ตัดสต๊อก P1 เฉพาะของ P1 (2 ชิ้น)", (await sohA()) === stockBefore - 2);
const ownLines = (await db.query(`select count(*)::int n, sum(wholesale_per_unit)::numeric w from pos_sale_line where pos_sale_id='${mixed.sale_id}' and owner='store'`)).rows[0];
check("บรรทัดของร้านเอง 2 บรรทัด ราคาส่ง 0", ownLines.n === 2 && Number(ownLines.w) === 0);
const tvMid = Number((await q1(6, `select tv_summary() j`)).j.today.retail_total);
check("ทีวีนับเฉพาะของ P1 (+18)", tvMid === tvBefore + 18);
const cyc2 = (await q1(2, `select store_cycle('${A}') j`)).j;
check("ยอดรอบปัจจุบันนับเฉพาะของ P1 (18 · ราคาส่ง 11)", Number(cyc2.since_last_close.retail) === 18 && Number(cyc2.since_last_close.wholesale) === 11);
await expectOk("ขายของร้านแบบใส่ราคาเอง (PromptPay)", () => as(2, mkSale("p2-own-0001", "promptpay_demo", [{ item_name: "ขนมบ้าน", price: 20, qty: 1 }])));

// SD-05 ขายเชื่อ
const custId = (await expectOk("เจ้าของ A เพิ่มลูกค้าเงินเชื่อ วงเงิน 50", () =>
  as(2, `insert into store_customer (store_id, nickname, phone, credit_limit) values ('${A}','ป้าแดง','0800000000',50) returning id`)))?.rows[0].id;
check("ส่งเสริมไม่เห็นชื่อลูกหนี้", (await as(4, `select * from store_customer`)).rows.length === 0);
check("ผู้บริหารไม่เห็นชื่อลูกหนี้", (await as(6, `select * from store_customer`)).rows.length === 0);
await expectErr("ขายเชื่อโดยไม่เลือกลูกค้าไม่ได้", () => as(2, mkSale("p2-cr-0000", "credit", [{ sku_id: U(1), qty: 1 }])));
const cr1 = await expectOk("ขายเชื่อ 3 ชิ้น = 27 บาท", () => as(2, mkSale("p2-cr-0001", "credit", [{ sku_id: U(1), qty: 3 }], "null", custId)));
const crSaleId = cr1?.rows[0].sale_id;
await expectErr("ขายเชื่อเกินวงเงิน 50 ไม่ได้", () => as(2, mkSale("p2-cr-0002", "credit", [{ sku_id: U(1), qty: 3 }], "null", custId)));
await expectErr("ส่งเสริมรับชำระแทนไม่ได้", () => as(4, `select record_credit_repayment('${custId}', 10, 'cash')`));
await expectOk("รับชำระเงินเชื่อ 10 บาท (เงินสด)", () => as(2, `select record_credit_repayment('${custId}', 10, 'cash')`));
await expectErr("รับชำระเกินยอดค้างไม่ได้", () => as(2, `select record_credit_repayment('${custId}', 20, 'cash')`));
const custs = (await q1(2, `select credit_customers('${A}') j`)).j;
check("เจ้าของเห็นลูกค้า ค้าง 17 บาท", custs.length === 1 && Number(custs[0].balance) === 17 && custs[0].nickname === "ป้าแดง");
check("ส่งเสริมเรียกรายชื่อลูกหนี้ได้ว่าง", (await q1(4, `select credit_customers('${A}') j`)).j.length === 0);
const repP = (await q1(4, `select store_report('${A}', current_date, current_date) j`)).j;
check("ส่งเสริมเห็นยอดเชื่อรวม 17 (ไม่มีชื่อ)", Number(repP?.credit?.outstanding) === 17 && !JSON.stringify(repP).includes("ป้าแดง"));

// ② ยกเลิกบิล
await expectErr("ส่งเสริมยกเลิกบิลแทนไม่ได้", () => as(4, `select void_pos_sale('${mixed.sale_id}', 'ลูกค้าเปลี่ยนใจ')`));
await expectErr("ยกเลิกบิลต้องมีเหตุผล", () => as(2, `select void_pos_sale('${mixed.sale_id}', ' ')`));
await expectErr("เจ้าของ B ยกเลิกบิลร้าน A ไม่ได้", () => as(3, `select void_pos_sale('${mixed.sale_id}', 'x')`));
await expectOk("เจ้าของ A ยกเลิกบิลผสม", () => as(2, `select void_pos_sale('${mixed.sale_id}', 'ลูกค้าเปลี่ยนใจ')`));
await expectErr("ยกเลิกซ้ำไม่ได้", () => as(2, `select void_pos_sale('${mixed.sale_id}', 'ซ้ำ')`));
check("ยกเลิกแล้วคืนสต๊อก P1 2 ชิ้น", (await sohA()) === stockBefore - 3);
await expectErr("บิลเดิมยังแก้ไม่ได้ (append-only)", () => db.query(`update pos_sale set status='reversed' where id='${mixed.sale_id}'`));
const tvAfter = (await q1(6, `select tv_summary() j`)).j;
check("ทีวีหักบิลที่ยกเลิก (เหลือ +27 จากบิลเชื่อ)", Number(tvAfter.today.retail_total) === tvBefore + 27);
await expectErr("ยกเลิกบิลเชื่อที่ชำระไปบางส่วนไม่ได้", () => as(2, `select void_pos_sale('${crSaleId}', 'คืนของ')`));
await expectErr("ยกเลิกบิลที่อยู่ในรอบปิดยอดแล้วไม่ได้", () => as(2, `select void_pos_sale('${saleId}', 'ย้อนหลัง')`));
const stk = (await q1(2, `select store_stock('${A}') j`)).j[0];
console.log("   สต๊อก P6 หลังยกเลิก:", { on_hand: stk.on_hand, sold_7d: stk.sold_7d });

// ① รายงาน + ปิดยอดประจำวัน
const rep = (await q1(2, `select store_report('${A}', current_date - 6, current_date) j`)).j;
check("รายงาน: บิลยกเลิก 1 · ของร้านเอง 20 · เชื่อ 27", rep.voids.count === 1 && Number(rep.totals.own_sales) === 20
  && Number(rep.methods.credit.amount) === 27);
check("รายงาน: รายวัน 7 แถว · มีสินค้าขายดี", rep.daily.length === 7 && rep.top_items.length >= 2);
check("รายงานของร้านอื่นว่าง", (await q1(3, `select store_report('${A}', current_date, current_date) j`)).j === null);
const day = (await q1(2, `select day_cash_summary('${A}', (now() at time zone 'Asia/Bangkok')::date) j`)).j;
const expected = 500 + Number(day.cash_sales) + Number(day.credit_repaid_cash);
console.log("   เงินสดวันนี้:", { cash_sales: day.cash_sales, repaid_cash: day.credit_repaid_cash, expected });
await expectErr("ส่งเสริมปิดยอดวันแทนไม่ได้", () => as(4, `select close_pos_day('${A}', 500, ${expected})`));
await expectErr("เงินสดไม่ตรงต้องมีหมายเหตุ", () => as(2, `select close_pos_day('${A}', 500, ${expected - 5})`));
const dc = (await expectOk("ปิดยอดประจำวัน เงินตรง", () => as(2, `select close_pos_day('${A}', 500, ${expected}) j`)))?.rows[0].j;
check("ส่วนต่างเงินสด = 0", Number(dc?.cash_diff) === 0);
await expectOk("ปิดยอดซ้ำได้ (ขาด 5 บาท + หมายเหตุ)", () => as(2, `select close_pos_day('${A}', 500, ${expected - 5}, 'ทอนเกิน')`));
await expectErr("แก้การปิดยอดวันไม่ได้", () => db.query(`update pos_day_close set counted_cash = 0`));
const bills = (await q1(2, `select store_bills('${A}', (now() at time zone 'Asia/Bangkok')::date) j`)).j;
check("บิลวันนี้: บิลยกเลิกมีเหตุผล · บิลเชื่อมีชื่อลูกค้า",
  bills.some((b) => b.voided_at && b.void_reason === "ลูกค้าเปลี่ยนใจ") && bills.some((b) => b.customer === "ป้าแดง"));
const billsP = (await q1(4, `select store_bills('${A}', (now() at time zone 'Asia/Bangkok')::date) j`)).j;
check("ส่งเสริมเห็นบิลแต่ไม่เห็นชื่อลูกค้า", billsP.length === bills.length && billsP.every((b) => b.customer === null));
const aud = (await db.query(`select after_data from audit_log where table_name='store_customer'`)).rows[0]?.after_data;
check("audit_log ของลูกหนี้ไม่มีชื่อ/เบอร์", aud && !("nickname" in aud) && !("phone" in aud));
await expectErr("แก้รายการเงินเชื่อ (superuser) ไม่ได้", () => db.query(`update customer_credit_entry set amount = 1`));
const nt3 = (await db.query(`select (select count(*) from store_item where not is_test) + (select count(*) from store_customer where not is_test)
  + (select count(*) from customer_credit_entry where not is_test) + (select count(*) from pos_day_close where not is_test) as n`)).rows[0].n;
check("is_test = true ทุกแถวในตารางชุด 3", Number(nt3) === 0);
const cl2rs = (await db.query(`select id from round_store where store_id='${A}' and status not in ('closed','paid')`)).rows[0]?.id;
await db.exec(`update round_store set status='received' where id='${cl2rs}'`);
const cl2 = (await expectOk("ปิดยอดรอบ 2 (ของร้านเอง/บิลยกเลิกไม่นับ)", () => as(7, `select close_round_store('${cl2rs}') j`)))?.rows[0].j;
console.log("   ปิดยอดรอบ 2:", cl2);
check("ยอดขายปลีกรอบ 2 = บิลเชื่อ 27 เท่านั้น", Number(cl2?.retail_total) === 27 && Number(cl2?.wholesale_total) === 16.5);

console.log(`\nผล: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
