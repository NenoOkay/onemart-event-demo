import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { baht, num, ROUND_STORE_STATUS } from "@/lib/labels";
import { AdminFrame, loadAdmin } from "./AdminFrame";

// หลังบ้าน · ภาพรวมวงจรฝากขายทุกร้าน (B2–B4) — ไม่มี % ผลตอบแทน/คาดการณ์ (กติกาข้อ 2)
export default function AdminPage() {
  return (
    <Suspense fallback={<p className="p-6 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { me, overview: o } = await loadAdmin();
  const stockValue = o.stores.reduce((a, s) => a + Number(s.stock_wholesale_value), 0);
  const balance = o.stores.reduce((a, s) => a + Number(s.balance), 0);
  const waitReceive = o.shipments.filter((s) => s.status === "delivered").length;
  const waitConfirm = o.payments.filter((p) => p.status === "submitted").length;
  const toClose = o.rounds.filter((r) => r.status === "received" || r.status === "counting").length;

  return (
    <AdminFrame me={me} active="home">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="สินค้า P1 ที่ฝากในร้าน (ราคาส่ง)" value={`฿${baht(stockValue)}`} href="/admin/stock" />
        <Card label="ร้านค้างนำส่ง" value={`฿${baht(balance)}`} href="/admin/settlement" />
        <Card label="รอร้านตรวจรับ" value={`${num(waitReceive)} รายการ`} href="/admin/shipments" />
        <Card label="รอบัญชียืนยันเงิน" value={`${num(waitConfirm)} รายการ`} href="/admin/settlement" hot={waitConfirm > 0} />
      </section>

      <section className="overflow-x-auto rounded-xl border border-zinc-200">
        <table className="w-full min-w-[640px] text-left">
          <thead className="bg-zinc-50 text-sm text-zinc-600">
            <tr><th className="p-3">ร้าน</th><th className="p-3">รอบปัจจุบัน</th><th className="p-3 text-right">สต๊อก (ชิ้น)</th>
              <th className="p-3 text-right">มูลค่าราคาส่ง</th><th className="p-3 text-right">ใกล้หมด</th><th className="p-3 text-right">ค้างนำส่ง</th></tr>
          </thead>
          <tbody>
            {o.stores.map((s) => (
              <tr key={s.id} className="border-t border-zinc-100">
                <td className="p-3 font-semibold">{s.name}</td>
                <td className="p-3 text-sm">{s.active_round ? `รอบ ${s.active_round.round_no} · ${ROUND_STORE_STATUS[s.active_round.status]}` : "รอรอบส่งของถัดไป"}</td>
                <td className="p-3 text-right tabular-nums">{num(s.stock_units)}</td>
                <td className="p-3 text-right tabular-nums">{baht(s.stock_wholesale_value)}</td>
                <td className={`p-3 text-right tabular-nums ${s.low_count ? "font-bold text-orange-700" : ""}`}>{num(s.low_count)}</td>
                <td className="p-3 text-right tabular-nums">{baht(s.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {toClose > 0 && <p className="text-sm text-zinc-600">มี {num(toClose)} รอบที่รับของแล้วและยังไม่ปิดยอด — ปิดยอดได้ที่ B4</p>}
      <p className="text-xs text-zinc-500">วงจร: B3 ส่งของ → ร้านตรวจรับบน POS → ขาย/นับสต๊อก → B4 ปิดยอดตามบิลจริง → ร้านแจ้งนำส่ง → บัญชียืนยัน = เงินรับจริงบนทีวี</p>
    </AdminFrame>
  );
}

function Card({ label, value, href, hot }: { label: string; value: string; href: string; hot?: boolean }) {
  return (
    <Link href={href} className={`flex flex-col gap-1 rounded-xl p-4 ${hot ? "bg-orange-100" : "bg-brand-soft"}`}>
      <span className="text-sm text-brand-dark">{label}</span>
      <span className="text-2xl font-bold tabular-nums text-brand">{value}</span>
    </Link>
  );
}
