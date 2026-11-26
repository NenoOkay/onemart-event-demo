"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { dateTimeTh, num, SHIPMENT_TYPE } from "@/lib/labels";

type Line = { line_id: string; sku_id: string; sku_code: string; name: string; size_desc: string; qty: number; units_per_pack: number };
export type PendingShipment = { id: string; shipment_type: string; delivered_at: string | null; lines: Line[] };

export function ReceiveScreen({ shipments }: { shipments: PendingShipment[] }) {
  const [done, setDone] = useState<string | null>(null);
  if (!shipments.length) {
    return (
      <section className="flex flex-col items-center gap-3 p-6 text-center">
        {done && <p role="status" className="w-full rounded-lg bg-emerald-100 p-3 text-emerald-900">{done}</p>}
        <p className="text-lg text-zinc-600">ไม่มีสินค้ารอตรวจรับ</p>
        <p className="text-sm text-zinc-500">เมื่อ P1 ส่งของมาถึงร้าน รายการจะขึ้นที่นี่</p>
        <Link href="/pos/stock" className="min-h-12 rounded-lg bg-brand px-5 py-3 font-semibold text-white">ดูสต๊อกในร้าน</Link>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-4 p-3">
      {done && <p role="status" className="rounded-lg bg-emerald-100 p-3 text-emerald-900">{done}</p>}
      {shipments.map((s) => <ShipmentCard key={s.id} shipment={s} onDone={setDone} />)}
    </section>
  );
}

function ShipmentCard({ shipment, onDone }: { shipment: PendingShipment; onDone: (msg: string) => void }) {
  const router = useRouter();
  // ค่าเริ่มต้น = รับครบตามที่ส่ง · ร้านปรับลดเมื่อของขาด/ชำรุด
  const [received, setReceived] = useState<Record<string, number>>(
    () => Object.fromEntries(shipment.lines.map((l) => [l.line_id, l.qty])),
  );
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rejected = shipment.lines.reduce((a, l) => a + (l.qty - received[l.line_id]), 0);
  const totalUnits = shipment.lines.reduce((a, l) => a + received[l.line_id], 0);

  const set = (id: string, max: number, v: number) => setReceived((r) => ({ ...r, [id]: Math.max(0, Math.min(max, v)) }));

  async function confirm() {
    if (rejected > 0 && !reason.trim()) {
      setError("มีสินค้าที่ไม่รับ — กรุณาระบุเหตุผล เช่น ขาด ชำรุด ใกล้หมดอายุ");
      return;
    }
    setSaving(true);
    setError(null);
    const { error } = await createClient().rpc("receive_shipment", {
      p_shipment_id: shipment.id,
      p_lines: shipment.lines.map((l) => ({ line_id: l.line_id, received: received[l.line_id], rejected: l.qty - received[l.line_id] })),
      p_reason: reason.trim() || null,
    });
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    onDone(`รับสินค้าแล้ว ${num(totalUnits)} ชิ้น — เข้าสต๊อกฝากขายของร้าน (ยังเป็นของ P1 จนกว่าจะขายได้)`);
    router.refresh();
  }

  return (
    <article className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3">
      <header>
        <h2 className="text-lg font-bold">ส่งของ{SHIPMENT_TYPE[shipment.shipment_type] ?? ""} · {shipment.lines.length} รายการ</h2>
        <p className="text-sm text-zinc-500">ส่งถึงร้าน {dateTimeTh(shipment.delivered_at)} · นับของจริงแล้วแก้จำนวนที่รับ</p>
      </header>
      <ul className="flex flex-col">
        {shipment.lines.map((l) => {
          const r = received[l.line_id];
          return (
            <li key={l.line_id} className="flex items-center gap-2 border-b border-zinc-100 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{l.name} <span className="text-sm text-zinc-500">{l.size_desc}</span></div>
                <div className="text-sm text-zinc-500">
                  ส่งมา {num(l.qty)} ชิ้น{l.units_per_pack > 1 && ` (${num(l.qty / l.units_per_pack)} แพ็ก)`}
                  {r < l.qty && <span className="ml-1 font-semibold text-orange-700">ไม่รับ {num(l.qty - r)}</span>}
                </div>
              </div>
              <button aria-label={`ลด ${l.name}`} onClick={() => set(l.line_id, l.qty, r - 1)}
                className="h-12 w-12 rounded-lg bg-zinc-100 text-2xl font-bold active:bg-zinc-300">−</button>
              <span className="w-10 text-center text-xl font-semibold tabular-nums">{r}</span>
              <button aria-label={`เพิ่ม ${l.name}`} onClick={() => set(l.line_id, l.qty, r + 1)}
                className="h-12 w-12 rounded-lg bg-zinc-100 text-2xl font-bold active:bg-zinc-300">+</button>
            </li>
          );
        })}
      </ul>
      {rejected > 0 && (
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold text-orange-800">เหตุผลที่ไม่รับ {num(rejected)} ชิ้น</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น กล่องบุบ 2 ชิ้น"
            className="min-h-12 rounded-lg border border-zinc-300 px-3 text-lg" />
        </label>
      )}
      {error && <p role="alert" className="rounded bg-red-100 p-2 text-red-900">{error}</p>}
      <button onClick={confirm} disabled={saving}
        className="min-h-14 rounded-xl bg-brand text-xl font-bold text-white active:bg-brand-dark disabled:opacity-40">
        {saving ? "กำลังบันทึก…" : `ยืนยันรับสินค้า ${num(totalUnits)} ชิ้น`}
      </button>
      <p className="text-xs text-zinc-500">การกดยืนยัน = เจ้าของร้านลงนามรับมอบ · รับแล้วแก้ไม่ได้ ของเสีย/หายหลังรับมอบร้านรับผิดชอบตามราคาส่ง</p>
    </article>
  );
}
