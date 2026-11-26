"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht, dateTimeTh, num } from "@/lib/labels";
import { getPrinter } from "@/lib/printing";
import { buildDayCloseSlip } from "@/lib/printing/dayClose";

export type DaySummary = {
  business_date: string;
  cash_sales: number; promptpay_sales: number; credit_sales: number;
  credit_repaid_cash: number; credit_repaid_transfer: number;
  totals: { bills: number; sales: number; own_sales: number; p1_wholesale: number };
  voids: { count: number; amount: number };
  last_close: { opening_cash: number; counted_cash: number; expected_cash: number; cash_diff: number; note: string | null; created_at: string } | null;
};

const toNum = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(/[^\d.]/g, "")));

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between py-1"><span>{label}</span><span className="tabular-nums">{value}</span></div>;
}

export function DayCloseForm({ storeId, storeName, summary: s }: { storeId: string; storeName: string; summary: DaySummary }) {
  const router = useRouter();
  const [opening, setOpening] = useState(s.last_close ? String(s.last_close.opening_cash) : "");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const open = Number.isNaN(toNum(opening)) ? 0 : toNum(opening);
  const expected = Math.round((open + Number(s.cash_sales) + Number(s.credit_repaid_cash)) * 100) / 100;
  const cnt = toNum(counted);
  const diff = Number.isNaN(cnt) ? null : Math.round((cnt - expected) * 100) / 100;

  async function save() {
    setSaving(true);
    setError(null);
    setStatus(null);
    const { data, error } = await createClient().rpc("close_pos_day", {
      p_store_id: storeId, p_opening_cash: open, p_counted_cash: cnt, p_note: note || null,
    });
    setSaving(false);
    if (error) { setError(error.message); return; }
    const r = data as { expected_cash: number; cash_diff: number };
    try {
      const printer = await getPrinter();
      const res = await printer.print(buildDayCloseSlip({
        storeName, businessDate: s.business_date, closedAt: new Date().toISOString(),
        bills: Number(s.totals.bills), sales: Number(s.totals.sales), cashSales: Number(s.cash_sales),
        promptpaySales: Number(s.promptpay_sales), creditSales: Number(s.credit_sales),
        creditRepaidCash: Number(s.credit_repaid_cash), voidCount: Number(s.voids.count), voidAmount: Number(s.voids.amount),
        ownSales: Number(s.totals.own_sales), p1Wholesale: Number(s.totals.p1_wholesale),
        openingCash: open, expectedCash: Number(r.expected_cash), countedCash: cnt, note: note || null,
      }));
      setStatus(res.printed ? `บันทึกแล้ว · ส่งพิมพ์สรุปยอด (${printer.name})` : `บันทึกแล้ว · ${res.note ?? "พิมพ์ไม่ได้"}`);
    } catch (e) {
      setStatus(`บันทึกแล้ว · พิมพ์ไม่สำเร็จ: ${(e as Error).message}`);
    }
    setCounted("");
    setNote("");
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 p-3 pb-8">
      <div className="rounded-xl bg-brand-soft p-3">
        <div className="text-sm text-brand-dark">ยอดขายวันนี้ · {num(s.totals.bills)} บิล</div>
        <div className="text-3xl font-bold tabular-nums text-brand">฿{baht(s.totals.sales)}</div>
      </div>
      <div className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
        <Row label="เงินสด" value={baht(s.cash_sales)} />
        <Row label="PromptPay (ตัวอย่าง)" value={baht(s.promptpay_sales)} />
        <Row label="เงินเชื่อ" value={baht(s.credit_sales)} />
        <Row label="รับชำระเชื่อ (เงินสด / โอน)" value={`${baht(s.credit_repaid_cash)} / ${baht(s.credit_repaid_transfer)}`} />
        {Number(s.voids.count) > 0 && <Row label={`ยกเลิก ${num(s.voids.count)} บิล (ไม่นับ)`} value={baht(s.voids.amount)} />}
        <Row label="ของร้านเอง (รวมในยอดแล้ว)" value={baht(s.totals.own_sales)} />
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-zinc-600">เงินทอนตั้งต้นในลิ้นชัก (บาท)</span>
        <input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0"
          className="min-h-12 rounded-lg border border-zinc-300 px-3 text-xl tabular-nums" />
      </label>
      <div className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2">
        <span>เงินสดที่ควรมี</span><span className="text-2xl font-bold tabular-nums">฿{baht(expected)}</span>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-zinc-600">นับเงินสดได้จริง (บาท)</span>
        <input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="นับแล้วใส่ตรงนี้"
          className="min-h-12 rounded-lg border border-zinc-300 px-3 text-xl tabular-nums" />
      </label>
      {diff !== null && (
        <p className={`rounded-lg px-3 py-2 text-lg font-semibold ${diff === 0 ? "bg-emerald-100 text-emerald-900" : "bg-orange-100 text-orange-900"}`}>
          {diff === 0 ? "เงินสดตรง" : diff > 0 ? `เงินเกิน ฿${baht(diff)}` : `เงินขาด ฿${baht(-diff)}`}
        </p>
      )}
      {diff !== null && diff !== 0 && (
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="หมายเหตุ (ต้องใส่เมื่อเงินไม่ตรง)"
          className="min-h-12 rounded-lg border border-zinc-300 px-3" aria-label="หมายเหตุ" />
      )}
      {error && <p role="alert" className="rounded bg-red-100 p-2 text-sm text-red-900">{error}</p>}
      {status && <p role="status" className="rounded bg-emerald-100 p-2 text-sm text-emerald-900">{status}</p>}
      <button onClick={save} disabled={saving || diff === null || (diff !== 0 && !note.trim())}
        className="min-h-14 rounded-xl bg-brand text-xl font-bold text-white active:bg-brand-dark disabled:opacity-40">
        {saving ? "กำลังบันทึก…" : "บันทึกปิดยอด · พิมพ์สรุป"}
      </button>
      {s.last_close && (
        <p className="text-sm text-zinc-500">
          ปิดยอดล่าสุดวันนี้ {dateTimeTh(s.last_close.created_at)} · นับได้ ฿{baht(s.last_close.counted_cash)}
          {Number(s.last_close.cash_diff) !== 0 && ` · ส่วนต่าง ${baht(s.last_close.cash_diff)}`} — ปิดซ้ำได้ ระบบเก็บทุกครั้ง
        </p>
      )}
    </section>
  );
}
