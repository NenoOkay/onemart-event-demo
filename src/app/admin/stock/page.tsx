import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { baht, dateTh, num } from "@/lib/labels";
import type { StockRow } from "@/lib/pos/stock";
import { AdminFrame, loadAdmin } from "../AdminFrame";

// B2 · สต๊อกฝากขาย ราย SKU ราย ร้าน · กรรมสิทธิ์ P1 · ธงใกล้หมด · เสนอเติมเท่าที่ขาย
export default function StockPage({ searchParams }: PageProps<"/admin/stock">) {
  return (
    <Suspense fallback={<p className="p-6 text-zinc-500">กำลังโหลด…</p>}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: { searchParams: PageProps<"/admin/stock">["searchParams"] }) {
  await connection();
  const { supabase, me, overview: o } = await loadAdmin();
  const sp = await searchParams;
  const code = typeof sp.store === "string" ? sp.store : o.stores[0]?.code;
  const store = o.stores.find((s) => s.code === code) ?? o.stores[0];
  const { data, error } = store ? await supabase.rpc("store_stock", { p_store_id: store.id }) : { data: [], error: null };
  if (error) throw new Error(error.message);
  const rows = (data as StockRow[] | null) ?? [];
  const suggest = rows.filter((r) => r.low);

  return (
    <AdminFrame me={me} active="stock">
      <div className="flex flex-wrap gap-2">
        {o.stores.map((s) => (
          <Link key={s.id} href={`/admin/stock?store=${s.code}`}
            className={`flex min-h-12 flex-col justify-center rounded-lg px-4 py-1 ${s.id === store?.id ? "bg-brand text-white" : "bg-white ring-1 ring-zinc-300"}`}>
            <span className="font-semibold">{s.name}</span>
            <span className="text-xs opacity-80">฿{baht(s.stock_wholesale_value)} · ใกล้หมด {num(s.low_count)}</span>
          </Link>
        ))}
      </div>

      {store && (
        <>
          <p className="text-sm text-zinc-600">
            สินค้าทั้งหมดเป็น <b>ทรัพย์สินของ PROJECT ONE (ฝากขาย)</b> จนกว่าจะขายได้ · ร้านไม่มีต้นทุนล่วงหน้า ·
            มูลค่าคงเหลือตามราคาส่ง <b>฿{baht(store.stock_wholesale_value)}</b>
          </p>
          {suggest.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-orange-50 p-3 ring-1 ring-orange-200">
              <span className="font-semibold text-orange-900">เสนอเติมเท่าที่ขาย {num(suggest.length)} รายการ</span>
              <Link href={`/admin/shipments?store=${store.code}`} className="ml-auto min-h-10 rounded-lg bg-brand px-4 py-2 font-semibold text-white">
                สร้างรอบส่งของ →
              </Link>
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-zinc-200">
            <table className="w-full min-w-[720px] text-left">
              <thead className="bg-zinc-50 text-sm text-zinc-600">
                <tr><th className="p-3">สินค้า</th><th className="p-3 text-right">คงเหลือ</th><th className="p-3 text-right">ขาย 7 วัน</th>
                  <th className="p-3 text-right">ขายตั้งแต่รับล่าสุด</th><th className="p-3">รับล่าสุด</th>
                  <th className="p-3 text-right">ราคาส่ง/ชิ้น</th><th className="p-3 text-right">มูลค่าคงเหลือ</th><th className="p-3">สถานะ</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.sku_id} className={`border-t border-zinc-100 ${r.low ? "bg-orange-50/60" : ""}`}>
                    <td className="p-3"><div className="font-medium">{r.name}</div><div className="text-xs text-zinc-500">{r.sku_code} · {r.size_desc}</div></td>
                    <td className="p-3 text-right font-semibold tabular-nums">{num(r.on_hand)}</td>
                    <td className="p-3 text-right tabular-nums">{num(r.sold_7d)}</td>
                    <td className="p-3 text-right tabular-nums">{num(r.sold_since_receipt)}</td>
                    <td className="p-3 text-sm">{dateTh(r.last_receipt_at)}</td>
                    <td className="p-3 text-right tabular-nums">{baht(r.unit_wholesale)}</td>
                    <td className="p-3 text-right tabular-nums">{baht(r.on_hand * Number(r.unit_wholesale ?? 0))}</td>
                    <td className="p-3 text-sm">{r.on_hand <= 0 ? <b className="text-red-700">หมด</b> : r.low ? <b className="text-orange-700">ใกล้หมด</b> : "ปกติ"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-zinc-500">ใกล้หมด = คงเหลือน้อยกว่ายอดขายจริง 7 วันล่าสุด (ไม่ใช่ค่าที่ตั้งเอง)</p>
        </>
      )}
    </AdminFrame>
  );
}
