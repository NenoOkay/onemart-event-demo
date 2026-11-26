import { Suspense } from "react";
import { connection } from "next/server";
import { baht, dateTimeTh, num, SHIPMENT_STATUS, SHIPMENT_TYPE } from "@/lib/labels";
import type { StockRow } from "@/lib/pos/stock";
import { AdminFrame, loadAdmin } from "../AdminFrame";
import { ShipmentForm } from "./ShipmentForm";

// B3 · รอบส่งของ: สร้างการส่ง (เสนอจำนวนเติมเท่าที่ขาย) → ร้านตรวจรับบน POS
export default function ShipmentsPage({ searchParams }: PageProps<"/admin/shipments">) {
  return (
    <Suspense fallback={<p className="p-6 text-zinc-500">กำลังโหลด…</p>}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: { searchParams: PageProps<"/admin/shipments">["searchParams"] }) {
  await connection();
  const { supabase, me, overview: o } = await loadAdmin();
  const sp = await searchParams;
  const store = o.stores.find((s) => s.code === sp.store) ?? o.stores[0];
  const { data } = store ? await supabase.rpc("store_stock", { p_store_id: store.id }) : { data: [] };
  const canCreate = me.role === "admin" || me.role === "purchasing";

  return (
    <AdminFrame me={me} active="shipments">
      {canCreate && store ? (
        <ShipmentForm key={store.id} stores={o.stores.map((s) => ({ id: s.id, code: s.code, name: s.name }))} store={store}
          rows={(data as StockRow[] | null) ?? []} />
      ) : (
        <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">บัญชีนี้ดูรายการได้อย่างเดียว · สร้างรอบส่งของได้เฉพาะผู้ดูแล/จัดซื้อ</p>
      )}

      <h2 className="pt-2 text-lg font-bold">การส่งล่าสุด</h2>
      <div className="overflow-x-auto rounded-xl border border-zinc-200">
        <table className="w-full min-w-[760px] text-left">
          <thead className="bg-zinc-50 text-sm text-zinc-600">
            <tr><th className="p-3">ร้าน</th><th className="p-3">รอบ</th><th className="p-3">ประเภท</th><th className="p-3">ส่งถึง</th>
              <th className="p-3 text-right">ส่ง/รับ/ไม่รับ (ชิ้น)</th><th className="p-3 text-right">มูลค่ารับ (ราคาส่ง)</th><th className="p-3">สถานะ</th></tr>
          </thead>
          <tbody>
            {o.shipments.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-zinc-500">ยังไม่มีการส่งของผ่านระบบ</td></tr>}
            {o.shipments.map((s) => (
              <tr key={s.id} className="border-t border-zinc-100">
                <td className="p-3 font-medium">{s.store_name}</td>
                <td className="p-3">{s.round_no}</td>
                <td className="p-3">{SHIPMENT_TYPE[s.shipment_type]}</td>
                <td className="p-3 text-sm">{dateTimeTh(s.delivered_at)}</td>
                <td className="p-3 text-right tabular-nums">{num(s.units_shipped)} / {num(s.units_received)} / {num(s.units_rejected)}</td>
                <td className="p-3 text-right tabular-nums">{s.status === "delivered" ? "—" : baht(s.wholesale_value_total)}</td>
                <td className="p-3 text-sm">
                  <span className={s.status === "delivered" ? "font-semibold text-orange-700" : ""}>{SHIPMENT_STATUS[s.status]}</span>
                  {s.reason && <div className="text-xs text-zinc-500">เหตุผล: {s.reason}</div>}
                  {s.received_by_owner_at && <div className="text-xs text-zinc-500">ร้านลงนามรับ {dateTimeTh(s.received_by_owner_at)}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-500">ค่าขนส่งจริงเทียบเป้า 200 บาท/ร้าน/รอบ (เปรียบเทียบเท่านั้น) · บันทึกค่าใช้จ่ายขนส่ง — เฟสถัดไป</p>
    </AdminFrame>
  );
}
