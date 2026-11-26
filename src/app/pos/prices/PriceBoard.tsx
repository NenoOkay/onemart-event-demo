"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht, dateTh, num } from "@/lib/labels";

export type PriceRow = {
  sku_id: string; sku_code: string; name: string; size_desc: string;
  price: number | null; price_since: string | null; recommended: number | null; convenience: number | null;
  wholesale: number | null; pending_price: number | null; on_hand: number;
};

function Ref({ label, value }: { label: string; value: number | null }) {
  return (
    <span className="whitespace-nowrap">
      {label} <span className="font-semibold tabular-nums">{value == null ? "—" : baht(value)}</span>
    </span>
  );
}

export function PriceBoard({ storeId, rows }: { storeId: string; rows: PriceRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const shown = query.trim() ? rows.filter((r) => `${r.name} ${r.sku_code}`.toLowerCase().includes(query.trim().toLowerCase())) : rows;

  function start(r: PriceRow, preset?: number | null) {
    setEditing(r.sku_id);
    setValue(String(preset ?? r.price ?? r.recommended ?? ""));
    setMsg(null);
  }

  async function save(r: PriceRow) {
    const price = Number(value);
    if (!(price > 0)) { setMsg({ ok: false, text: "ใส่ราคาที่มากกว่า 0" }); return; }
    setSaving(true);
    const { data, error } = await createClient().rpc("set_store_price", { p_store_id: storeId, p_sku_id: r.sku_id, p_price: price });
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error.message }); return; }
    setEditing(null);
    setMsg({ ok: true, text: (data as { changed: boolean }).changed ? `ตั้งราคา ${r.name} ฿${baht(price)} แล้ว — มีผลกับบิลถัดไป` : "ราคาเท่าเดิม" });
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-2 px-3 pb-8 pt-3">
      <p className="text-sm text-zinc-600">
        ร้านตั้งราคาขายเอง · ระบบแสดงราคาแนะนำ ราคาร้านสะดวกซื้อ และราคาส่ง (ที่ต้องนำส่ง P1) ไว้เทียบ
      </p>
      <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder="ค้นหาชื่อสินค้า"
        className="min-h-12 rounded-lg border border-zinc-300 px-3 text-lg" />
      {msg && <p role="status" className={`rounded p-2 text-sm ${msg.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}`}>{msg.text}</p>}
      <ul className="flex flex-col">
        {shown.map((r) => {
          const margin = r.price != null && r.wholesale != null ? Number(r.price) - Number(r.wholesale) : null;
          const draft = Number(value);
          const draftMargin = r.wholesale != null && draft > 0 ? draft - Number(r.wholesale) : null;
          return (
            <li key={r.sku_id} className="flex flex-col gap-1 border-b border-zinc-100 py-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name} <span className="text-sm text-zinc-500">{r.size_desc}</span></div>
                  <div className="flex flex-wrap gap-x-3 text-xs text-zinc-600">
                    <Ref label="แนะนำ" value={r.recommended} />
                    <Ref label="ร้านสะดวกซื้อ" value={r.convenience} />
                    <Ref label="ราคาส่ง" value={r.wholesale} />
                  </div>
                </div>
                <button onClick={() => start(r)} className="flex min-h-12 min-w-24 flex-col items-end justify-center rounded-lg px-2 ring-1 ring-brand-line active:bg-brand-soft">
                  <span className="text-2xl font-bold tabular-nums">{r.price == null ? "ตั้งราคา" : baht(r.price)}</span>
                  {margin != null && <span className={`text-xs ${margin < 0 ? "text-red-700" : "text-emerald-700"}`}>ได้ ฿{baht(margin)}/ชิ้น</span>}
                </button>
              </div>
              {r.pending_price != null && (
                <div className="flex items-center gap-2 rounded bg-amber-50 px-2 py-1 text-sm text-amber-900">
                  ฝ่ายส่งเสริมกรอกราคาแทน ฿{baht(r.pending_price)} (รอร้านยืนยัน)
                  <button onClick={() => start(r, r.pending_price)} className="ml-auto min-h-10 rounded px-2 font-semibold ring-1 ring-amber-300">ใช้ราคานี้</button>
                </div>
              )}
              {editing === r.sku_id && (
                <div className="flex flex-col gap-2 rounded-lg bg-brand-soft p-2">
                  <div className="flex gap-2">
                    <input inputMode="decimal" autoFocus value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))}
                      aria-label={`ราคาขาย ${r.name}`} className="min-h-12 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 text-2xl tabular-nums" />
                    <button onClick={() => setEditing(null)} disabled={saving} className="min-h-12 rounded-lg bg-white px-3 ring-1 ring-zinc-300">ยกเลิก</button>
                    <button onClick={() => save(r)} disabled={saving} className="min-h-12 rounded-lg bg-brand px-4 font-bold text-white disabled:opacity-40">
                      {saving ? "…" : "บันทึก"}
                    </button>
                  </div>
                  {draftMargin != null && (
                    <p className={`text-sm ${draftMargin < 0 ? "font-semibold text-red-700" : "text-zinc-700"}`}>
                      {draftMargin < 0 ? `ต่ำกว่าราคาส่ง ฿${baht(-draftMargin)}/ชิ้น — ร้านยังต้องนำส่ง P1 ตามราคาส่ง` : `ร้านได้ ฿${baht(draftMargin)}/ชิ้น (ก่อนค่าใช้จ่ายร้าน)`}
                    </p>
                  )}
                  <p className="text-xs text-zinc-500">
                    คงเหลือ {num(r.on_hand)} ชิ้น · ราคาปัจจุบันใช้ตั้งแต่ {dateTh(r.price_since)} · ราคาเก่าเก็บไว้เป็นประวัติ
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
