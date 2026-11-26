"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht, num } from "@/lib/labels";
import type { StockRow } from "@/lib/pos/stock";

type StoreRef = { id: string; code: string; name: string };

// จำนวนเสนอ = ขายไปตั้งแต่รับล่าสุด (เติมเท่าที่ขาย · PL2-05) ปัดขึ้นเป็นแพ็กเต็ม
function suggestQty(r: StockRow): number {
  const sold = r.sold_since_receipt || (r.low ? r.sold_7d : 0);
  if (sold <= 0) return 0;
  return Math.ceil(sold / r.units_per_pack) * r.units_per_pack;
}

export function ShipmentForm({ stores, store, rows }: { stores: StoreRef[]; store: StoreRef; rows: StockRow[] }) {
  const router = useRouter();
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(rows.map((r) => [r.sku_id, suggestQty(r)])));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const lines = rows.filter((r) => (qty[r.sku_id] ?? 0) > 0);
  const units = lines.reduce((a, r) => a + qty[r.sku_id], 0);
  const value = lines.reduce((a, r) => a + qty[r.sku_id] * Number(r.unit_wholesale ?? 0), 0);

  async function create() {
    setSaving(true);
    setMsg(null);
    const { error } = await createClient().rpc("create_shipment", {
      p_store_id: store.id, p_shipment_type: "refill",
      p_lines: lines.map((r) => ({ sku_id: r.sku_id, qty: qty[r.sku_id] })),
    });
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error.message }); return; }
    setMsg({ ok: true, text: `ส่งของให้ ${store.name} แล้ว ${num(units)} ชิ้น — รอร้านตรวจรับบน POS` });
    setQty({});
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">สร้างรอบส่งของ (เติมเท่าที่ขาย)</h2>
        <select value={store.code} onChange={(e) => router.push(`/admin/shipments?store=${e.target.value}`)}
          className="ml-auto min-h-12 rounded-lg border border-zinc-300 px-3" aria-label="เลือกร้าน">
          {stores.map((s) => <option key={s.id} value={s.code}>{s.name}</option>)}
        </select>
      </div>
      <p className="text-sm text-zinc-600">ระบบเสนอจำนวน = ขายไปตั้งแต่รับล่าสุด ปัดเป็นแพ็กเต็ม · แก้จำนวนได้ · 0 = ไม่ส่ง</p>
      <div className="max-h-[420px] overflow-y-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-white text-sm text-zinc-600">
            <tr><th className="p-2">สินค้า</th><th className="p-2 text-right">คงเหลือ</th><th className="p-2 text-right">ขายตั้งแต่รับ</th><th className="p-2 text-right">ส่ง (ชิ้น)</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.sku_id} className={`border-t border-zinc-100 ${r.low ? "bg-orange-50/60" : ""}`}>
                <td className="p-2"><div className="font-medium">{r.name}</div><div className="text-xs text-zinc-500">{r.size_desc} · แพ็กละ {r.units_per_pack}</div></td>
                <td className="p-2 text-right tabular-nums">{num(r.on_hand)}</td>
                <td className="p-2 text-right tabular-nums">{num(r.sold_since_receipt)}</td>
                <td className="p-2 text-right">
                  <input inputMode="numeric" aria-label={`จำนวนส่ง ${r.name}`} value={String(qty[r.sku_id] ?? 0)}
                    onChange={(e) => setQty((q) => ({ ...q, [r.sku_id]: Number(e.target.value.replace(/\D/g, "") || 0) }))}
                    className="h-11 w-20 rounded-lg border border-zinc-300 text-right text-lg tabular-nums" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p role="status" className={`rounded p-2 ${msg.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}`}>{msg.text}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-zinc-600">{num(lines.length)} รายการ · {num(units)} ชิ้น · มูลค่าราคาส่ง ฿{baht(value)}</span>
        <button onClick={create} disabled={saving || !lines.length}
          className="ml-auto min-h-12 rounded-lg bg-brand px-6 font-bold text-white disabled:opacity-40">
          {saving ? "กำลังบันทึก…" : "ส่งของถึงร้าน"}
        </button>
      </div>
    </section>
  );
}
