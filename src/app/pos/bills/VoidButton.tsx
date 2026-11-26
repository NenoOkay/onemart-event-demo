"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht } from "@/lib/labels";

const REASONS = ["ลูกค้าเปลี่ยนใจ / คืนของ", "สแกนผิด / จำนวนผิด", "เลือกวิธีชำระผิด"];

// ยกเลิกบิล: เลือก/พิมพ์เหตุผล แล้วยืนยัน · ระบบสร้างบิลกลับรายการ คืนสต๊อก และกลับหนี้เชื่อ
export function VoidButton({ saleId, amount }: { saleId: string; amount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    const { error } = await createClient().rpc("void_pos_sale", { p_sale_id: saleId, p_reason: reason });
    setSaving(false);
    if (error) { setError(error.message); return; }
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="min-h-10 self-start rounded-lg px-3 text-sm text-red-700 ring-1 ring-red-200">
        ยกเลิกบิล
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-red-50 p-2">
      <div className="flex flex-wrap gap-1">
        {REASONS.map((r) => (
          <button key={r} onClick={() => setReason(r)}
            className={`min-h-10 rounded-full px-3 text-sm ${reason === r ? "bg-red-700 text-white" : "bg-white ring-1 ring-red-200"}`}>
            {r}
          </button>
        ))}
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="หรือพิมพ์เหตุผล"
        className="min-h-12 rounded-lg border border-zinc-300 px-3" aria-label="เหตุผลที่ยกเลิก" />
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <div className="flex gap-2">
        <button onClick={() => setOpen(false)} disabled={saving} className="min-h-12 flex-1 rounded-lg bg-white ring-1 ring-zinc-300">ไม่ยกเลิก</button>
        <button onClick={submit} disabled={saving || !reason.trim()}
          className="min-h-12 flex-1 rounded-lg bg-red-700 font-bold text-white disabled:opacity-40">
          {saving ? "กำลังยกเลิก…" : `ยืนยันยกเลิก ฿${baht(amount)}`}
        </button>
      </div>
      <p className="text-xs text-zinc-600">ระบบเก็บบิลเดิมไว้ และสร้างรายการยกเลิกพร้อมเหตุผล · ของ P1 คืนเข้าสต๊อก</p>
    </div>
  );
}
