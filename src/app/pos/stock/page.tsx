import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { num } from "@/lib/labels";
import type { StockRow } from "@/lib/pos/stock";
import { loadPosPage, PosFrame } from "../PosFrame";

// P6 · สต๊อกฝากขายในร้าน (อ่านอย่างเดียว) — ใกล้หมด = เหลือไม่พอขายอีก 7 วันตามยอดขายจริง
export default function StockPage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("store_stock", { p_store_id: owner.store.id });
  if (error) throw new Error(error.message);
  const rows = (data as StockRow[] | null) ?? [];
  const low = rows.filter((r) => r.low);
  const units = rows.reduce((a, r) => a + r.on_hand, 0);

  return (
    <PosFrame owner={owner} active="stock" pendingReceipts={pendingReceipts}>
      <section className="grid grid-cols-2 gap-2 p-3">
        <div className="rounded-xl bg-brand-soft p-3">
          <div className="text-sm text-brand-dark">คงเหลือทั้งร้าน</div>
          <div className="text-2xl font-bold tabular-nums text-brand">{num(units)} ชิ้น</div>
          <div className="text-xs text-brand-dark">{rows.length} รายการ · ของ P1 (ฝากขาย)</div>
        </div>
        <div className={`rounded-xl p-3 ${low.length ? "bg-orange-100" : "bg-emerald-50"}`}>
          <div className="text-sm">ใกล้หมด</div>
          <div className="text-2xl font-bold tabular-nums">{num(low.length)} รายการ</div>
          <div className="text-xs">เหลือไม่พอขายอีก 7 วัน</div>
        </div>
      </section>

      <div className="flex gap-2 px-3">
        <Link href="/pos/stock/count" className="flex min-h-12 flex-1 items-center justify-center rounded-lg bg-brand font-semibold text-white">
          นับสต๊อก
        </Link>
        <button disabled className="min-h-12 flex-1 rounded-lg border border-zinc-300 text-zinc-500" title="สั่งเติมผ่านระบบ — เฟสถัดไป">
          ขอเติมสินค้า <span className="text-xs">(เฟสถัดไป)</span>
        </button>
      </div>

      <ul className="flex flex-col px-3 pb-6 pt-2">
        {rows.map((r) => (
          <li key={r.sku_id} className="flex items-center gap-2 border-b border-zinc-100 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">
                {r.name} <span className="text-sm text-zinc-500">{r.size_desc}</span>
              </div>
              <div className="text-sm text-zinc-500">
                ขาย 7 วัน {num(r.sold_7d)} · ขายแล้วตั้งแต่รับล่าสุด {num(r.sold_since_receipt)}
              </div>
              {r.low && (
                <div className="text-sm font-semibold text-orange-700">
                  ใกล้หมด · เสนอเติมเท่าที่ขาย {num(r.sold_since_receipt || r.sold_7d)} ชิ้น
                </div>
              )}
            </div>
            <div className={`w-20 text-right text-2xl font-bold tabular-nums ${r.on_hand <= 0 ? "text-red-700" : r.low ? "text-orange-700" : ""}`}>
              {num(r.on_hand)}
              <div className="text-xs font-normal text-zinc-500">{r.base_uom}</div>
            </div>
          </li>
        ))}
      </ul>
    </PosFrame>
  );
}
