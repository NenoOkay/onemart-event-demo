"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht, CREDIT_ENTRY, dateTh, dateTimeTh, num } from "@/lib/labels";

export type CreditCustomer = {
  id: string; nickname: string; phone: string | null; credit_limit: number | null; note: string | null; status: string;
  balance: number; oldest_due: string | null; oldest_open_at: string | null; last_at: string | null;
  entries: { id: string; entry_type: string; amount: number; due_date: string | null; method: string | null;
             created_at: string; reason: string | null; bill_no: string | null }[];
};

export function CreditBook({ storeId, customers, today }: { storeId: string; customers: CreditCustomer[]; today: string }) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const [adding, setAdding] = useState(false);
  const [nick, setNick] = useState("");
  const [phone, setPhone] = useState("");
  const [limit, setLimit] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const total = customers.reduce((a, c) => a + Number(c.balance), 0);
  const overdue = customers.filter((c) => Number(c.balance) > 0 && c.oldest_due && c.oldest_due < today);

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!nick.trim()) return;
    setSaving(true);
    const { error } = await createClient().from("store_customer").insert({
      store_id: storeId, nickname: nick.trim(), phone: phone.trim() || null, credit_limit: limit ? Number(limit) : null,
    });
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error.code === "23505" ? "มีชื่อนี้ในร้านแล้ว" : error.message }); return; }
    setMsg({ ok: true, text: `เพิ่มลูกค้า ${nick.trim()} แล้ว` });
    setNick(""); setPhone(""); setLimit(""); setAdding(false);
    router.refresh();
  }

  async function repay(c: CreditCustomer) {
    const amt = Number(amount);
    if (!(amt > 0)) return;
    setSaving(true);
    const { error } = await createClient().rpc("record_credit_repayment", { p_customer_id: c.id, p_amount: amt, p_method: method });
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error.message }); return; }
    setMsg({ ok: true, text: `รับชำระจาก ${c.nickname} ฿${baht(amt)} แล้ว` });
    setAmount("");
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 px-3 pb-8 pt-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-orange-50 p-3 ring-1 ring-orange-200">
          <div className="text-sm">ค้างรับทั้งหมด</div>
          <div className="text-2xl font-bold tabular-nums">฿{baht(total)}</div>
          <div className="text-xs">{num(customers.filter((c) => Number(c.balance) > 0).length)} คน</div>
        </div>
        <div className={`rounded-xl p-3 ${overdue.length ? "bg-red-50 ring-1 ring-red-200" : "bg-emerald-50"}`}>
          <div className="text-sm">เกินกำหนด</div>
          <div className="text-2xl font-bold tabular-nums">{num(overdue.length)} คน</div>
          <div className="text-xs">นับจากบิลเก่าที่ยังไม่ได้ชำระ</div>
        </div>
      </div>
      <p className="text-xs text-zinc-500">
        ชื่อลูกค้าเห็นเฉพาะเจ้าของร้าน (P1/ฝ่ายส่งเสริมเห็นยอดรวมเท่านั้น) · บิลเชื่อนับเป็นยอดขายแล้ว ร้านยังนำส่ง P1 ตามปกติ
      </p>
      {msg && <p role="status" className={`rounded p-2 text-sm ${msg.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}`}>{msg.text}</p>}

      {adding ? (
        <form onSubmit={addCustomer} className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3">
          <input value={nick} onChange={(e) => setNick(e.target.value)} placeholder="ชื่อเล่น / ชื่อที่ร้านเรียก" maxLength={60} autoFocus
            className="min-h-12 rounded-lg border border-zinc-300 px-3 text-lg" aria-label="ชื่อลูกค้า" />
          <div className="flex gap-2">
            <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d-]/g, ""))} inputMode="tel" placeholder="เบอร์ (ถ้ามี)"
              className="min-h-12 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3" aria-label="เบอร์โทร" />
            <input value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="วงเงิน (ว่าง = ไม่จำกัด)"
              className="min-h-12 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3" aria-label="วงเงิน" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setAdding(false)} className="min-h-12 flex-1 rounded-lg ring-1 ring-zinc-300">ยกเลิก</button>
            <button disabled={saving || !nick.trim()} className="min-h-12 flex-1 rounded-lg bg-brand font-bold text-white disabled:opacity-40">บันทึกลูกค้า</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setAdding(true)} className="min-h-12 rounded-lg border border-brand font-semibold text-brand">+ เพิ่มลูกค้าเงินเชื่อ</button>
      )}

      <ul className="flex flex-col">
        {customers.length === 0 && <li className="py-4 text-center text-zinc-500">ยังไม่มีลูกค้าเงินเชื่อ — ขายเชื่อได้จากหน้ารับเงิน</li>}
        {customers.map((c) => {
          const late = Number(c.balance) > 0 && c.oldest_due && c.oldest_due < today;
          // อายุหนี้ = วันนี้ (เวลาไทย) − วันที่ของบิลเชื่อเก่าสุดที่ยังไม่ถูกตัดชำระ
          const openDay = c.oldest_open_at ? new Date(new Date(c.oldest_open_at).getTime() + 7 * 3600_000).toISOString().slice(0, 10) : null;
          const days = openDay ? Math.round((Date.parse(today) - Date.parse(openDay)) / 86_400_000) : null;
          return (
            <li key={c.id} className="border-b border-zinc-100 py-2">
              <button onClick={() => { setOpenId(openId === c.id ? null : c.id); setAmount(""); }} className="flex w-full items-center gap-2 text-left">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{c.nickname} {c.phone && <span className="text-sm text-zinc-500">{c.phone}</span>}</div>
                  <div className="text-xs text-zinc-500">
                    {Number(c.balance) > 0
                      ? `ค้างนาน ${num(days ?? 0)} วัน${c.oldest_due ? ` · ครบกำหนด ${dateTh(c.oldest_due)}` : ""}`
                      : "ไม่มียอดค้าง"}
                    {c.credit_limit != null && ` · วงเงิน ฿${baht(c.credit_limit)}`}
                  </div>
                  {late && <span className="text-xs font-semibold text-red-700">เกินกำหนดชำระ</span>}
                </div>
                <span className={`text-xl font-bold tabular-nums ${Number(c.balance) > 0 ? "text-orange-700" : "text-zinc-400"}`}>฿{baht(c.balance)}</span>
              </button>
              {openId === c.id && (
                <div className="mt-2 flex flex-col gap-2 rounded-lg bg-zinc-50 p-2">
                  {Number(c.balance) > 0 && (
                    <div className="flex flex-col gap-2">
                      <div className="flex gap-2">
                        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="จำนวนที่รับ"
                          className="min-h-12 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 text-xl tabular-nums" aria-label="จำนวนรับชำระ" />
                        <button onClick={() => setAmount(String(c.balance))} className="min-h-12 rounded-lg bg-white px-3 ring-1 ring-zinc-300">ทั้งหมด</button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {(["cash", "transfer"] as const).map((m) => (
                          <button key={m} onClick={() => setMethod(m)}
                            className={`min-h-12 rounded-lg font-semibold ${method === m ? "bg-brand text-white" : "bg-white ring-1 ring-zinc-300"}`}>
                            {m === "cash" ? "เงินสด" : "โอนเงิน"}
                          </button>
                        ))}
                      </div>
                      <button onClick={() => repay(c)} disabled={saving || !(Number(amount) > 0)}
                        className="min-h-12 rounded-lg bg-emerald-700 font-bold text-white disabled:opacity-40">บันทึกรับชำระ</button>
                    </div>
                  )}
                  <ul className="text-sm">
                    {c.entries.map((e) => (
                      <li key={e.id} className="flex flex-wrap gap-x-2 border-t border-zinc-200 py-1">
                        <span className="text-zinc-500">{dateTimeTh(e.created_at)}</span>
                        <span>{CREDIT_ENTRY[e.entry_type]}{e.method ? ` (${e.method === "cash" ? "เงินสด" : "โอน"})` : ""}</span>
                        <span className={`ml-auto tabular-nums ${Number(e.amount) > 0 ? "text-orange-700" : "text-emerald-700"}`}>
                          {Number(e.amount) > 0 ? "+" : "−"}{baht(Math.abs(Number(e.amount)))}
                        </span>
                        {(e.bill_no || e.due_date || e.reason) && (
                          <span className="w-full text-xs text-zinc-500">
                            {e.bill_no}{e.due_date && ` · ครบกำหนด ${dateTh(e.due_date)}`}{e.reason && ` · ${e.reason}`}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
