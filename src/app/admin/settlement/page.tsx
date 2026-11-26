import { Suspense } from "react";
import { connection } from "next/server";
import { baht, dateTh, dateTimeTh, PAYMENT_METHOD, PAYMENT_STATUS, ROUND_STORE_STATUS, VERIFICATION_STATUS } from "@/lib/labels";
import { AdminFrame, loadAdmin } from "../AdminFrame";
import { CloseRoundButton, ReviewPayment } from "./Actions";

// B4 · รอบปิดยอดและนำส่งเงิน: ยอดขายส่งของที่ขายได้ = ร้านต้องนำส่ง · เงินรับจริง = บัญชียืนยันแล้ว
export default function SettlementPage() {
  return (
    <Suspense fallback={<p className="p-6 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { me, overview: o } = await loadAdmin();
  const canClose = me.role === "admin" || me.role === "accounting";
  const canReview = canClose;
  const pending = o.payments.filter((p) => p.status === "submitted");

  return (
    <AdminFrame me={me} active="settlement">
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">รอยืนยันรับเงิน ({pending.length})</h2>
        {pending.length === 0 && <p className="text-sm text-zinc-500">ไม่มีรายการรอยืนยัน</p>}
        {pending.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-orange-50 p-3 ring-1 ring-orange-200">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{p.store_name} · รอบ {p.round_no}</div>
              <div className="text-sm text-zinc-600">แจ้ง {dateTimeTh(p.paid_at)} · {PAYMENT_METHOD[p.method]}</div>
            </div>
            <div className="text-2xl font-bold tabular-nums">฿{baht(p.amount)}</div>
            {canReview ? <ReviewPayment id={p.id} /> : <span className="text-sm text-zinc-500">รอฝ่ายบัญชี</span>}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">รอบของร้าน</h2>
        <div className="overflow-x-auto rounded-xl border border-zinc-200">
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-zinc-50 text-sm text-zinc-600">
              <tr><th className="p-3">ร้าน · รอบ</th><th className="p-3">สถานะ</th><th className="p-3">ช่วงบิล</th>
                <th className="p-3 text-right">ขายปลีกจริง</th><th className="p-3 text-right">ต้องนำส่ง</th>
                <th className="p-3 text-right">รับแล้ว</th><th className="p-3 text-right">คงค้าง</th><th className="p-3" /></tr>
            </thead>
            <tbody>
              {o.rounds.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100">
                  <td className="p-3"><div className="font-medium">{r.store_name}</div><div className="text-xs text-zinc-500">รอบ {r.round_no} · รับของ {dateTh(r.received_at)}</div></td>
                  <td className="p-3 text-sm">
                    {ROUND_STORE_STATUS[r.status]}
                    {r.verification_status && <div className="text-xs text-zinc-500">ตรวจยอด: {VERIFICATION_STATUS[r.verification_status]}</div>}
                  </td>
                  <td className="p-3 text-xs text-zinc-600">{r.period_end ? `${r.period_start && !r.period_start.startsWith("-") ? dateTh(r.period_start) : "เริ่มต้น"} – ${dateTh(r.period_end)}` : "—"}</td>
                  <td className="p-3 text-right tabular-nums">{r.retail_total == null ? "—" : baht(r.retail_total)}</td>
                  <td className="p-3 text-right tabular-nums">{r.retail_total == null ? "—" : baht(r.due)}</td>
                  <td className="p-3 text-right tabular-nums">{baht(r.paid)}</td>
                  <td className="p-3 text-right font-semibold tabular-nums">{baht(r.balance)}</td>
                  <td className="p-3 text-right">
                    {canClose && (r.status === "received" || r.status === "counting") && <CloseRoundButton id={r.id} storeName={r.store_name} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {o.payments.some((p) => p.status !== "submitted") && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">ประวัติการนำส่ง</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {o.payments.filter((p) => p.status !== "submitted").map((p) => (
              <li key={p.id} className="flex flex-wrap gap-2 border-b border-zinc-100 py-1">
                <span className="font-medium">{p.store_name} · รอบ {p.round_no}</span>
                <span className="tabular-nums">฿{baht(p.amount)}</span>
                <span>{PAYMENT_METHOD[p.method]}</span>
                <span className={p.status === "confirmed" ? "text-emerald-700" : "text-red-700"}>{PAYMENT_STATUS[p.status]}</span>
                <span className="text-zinc-500">{dateTimeTh(p.approved_at)}</span>
                {p.reason && <span className="text-zinc-500">เหตุผล: {p.reason}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-zinc-500">
        ยอดต้องนำส่ง = ยอดขายส่งของที่ขายได้ (ตามบิล POS) + ของเสีย/สูญหายหลังรับมอบ × ราคาส่ง (PL2-05 · PL2-06) ·
        ร้านไม่ต้องขายหมดเซต · ผลประโยชน์ส่งเสริมคิดจากยอดที่ตรวจแล้ว (B5 · เฟสถัดไป)
      </p>
    </AdminFrame>
  );
}
