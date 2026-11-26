"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht } from "@/lib/labels";

export function CloseRoundButton({ id, storeName }: { id: string; storeName: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function close() {
    if (!window.confirm(`ปิดยอดรอบของ ${storeName} ตามบิล POS ถึงตอนนี้?\nปิดแล้วแก้ไม่ได้ (แก้ด้วยรายการกลับเท่านั้น)`)) return;
    setSaving(true);
    const { data, error } = await createClient().rpc("close_round_store", { p_round_store_id: id });
    setSaving(false);
    if (error) { setMsg(error.message); return; }
    const r = data as { retail_total: number; balance: number };
    setMsg(`ขายปลีก ฿${baht(r.retail_total)} · ต้องนำส่ง ฿${baht(r.balance)}`);
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button onClick={close} disabled={saving} className="min-h-10 rounded-lg bg-brand px-4 font-semibold text-white disabled:opacity-40">
        {saving ? "กำลังปิด…" : "ปิดยอดรอบ"}
      </button>
      {msg && <span className="text-xs text-zinc-600">{msg}</span>}
    </div>
  );
}

export function ReviewPayment({ id }: { id: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function review(confirm: boolean) {
    let reason: string | null = null;
    if (!confirm) {
      reason = window.prompt("เหตุผลที่ไม่ผ่าน (เช่น ยอดไม่ตรงสลิป)");
      if (!reason?.trim()) return;
    }
    setSaving(true);
    setError(null);
    const { error } = await createClient().rpc("review_store_payment", { p_payment_id: id, p_confirm: confirm, p_reason: reason });
    setSaving(false);
    if (error) { setError(error.message); return; }
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <button onClick={() => review(false)} disabled={saving} className="min-h-12 rounded-lg px-4 ring-1 ring-zinc-300 disabled:opacity-40">ไม่ผ่าน</button>
        <button onClick={() => review(true)} disabled={saving} className="min-h-12 rounded-lg bg-emerald-700 px-5 font-bold text-white disabled:opacity-40">
          ยืนยันรับเงิน
        </button>
      </div>
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </div>
  );
}
