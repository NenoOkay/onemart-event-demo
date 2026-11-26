"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baht } from "@/lib/labels";

export type StoreItem = { id: string; name: string; barcode: string | null; retail_price: number; status: "active" | "inactive" };

export function ItemManager({ storeId, items }: { storeId: string; items: StoreItem[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [barcode, setBarcode] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !(Number(price) > 0)) { setMsg({ ok: false, text: "ใส่ชื่อและราคาให้ครบ" }); return; }
    setSaving(true);
    const { error } = await createClient().from("store_item")
      .insert({ store_id: storeId, name: name.trim(), retail_price: Number(price), barcode: barcode.trim() || null });
    setSaving(false);
    if (error) {
      setMsg({ ok: false, text: error.code === "23505" ? "บาร์โค้ดนี้ลงทะเบียนในร้านแล้ว" : error.message });
      return;
    }
    setMsg({ ok: true, text: `เพิ่ม ${name.trim()} แล้ว — ขายได้ทันทีจากหน้าขาย` });
    setName(""); setPrice(""); setBarcode("");
    router.refresh();
  }

  async function update(id: string, patch: Partial<StoreItem>) {
    setSaving(true);
    const { error } = await createClient().from("store_item").update(patch).eq("id", id);
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error.message }); return; }
    setEditId(null);
    setMsg(null);
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 px-3 pb-8 pt-3">
      <p className="rounded-lg bg-zinc-50 p-2 text-sm text-zinc-700">
        ของที่ร้านหามาขายเอง (ไม่ใช่ของ P1) · ไม่นับในยอดนำส่ง P1 และไม่มีสต๊อกในระบบ ·
        บาร์โค้ดที่ตรงกับสินค้า P1 ลงทะเบียนไม่ได้ (นับเป็นของ P1)
      </p>
      <form onSubmit={add} className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3">
        <h2 className="font-bold">เพิ่มสินค้าของร้าน</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ชื่อสินค้า เช่น ไข่ไก่ ผักสด" maxLength={80}
          className="min-h-12 rounded-lg border border-zinc-300 px-3 text-lg" aria-label="ชื่อสินค้า" />
        <div className="flex gap-2">
          <input value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="ราคา (บาท)"
            className="min-h-12 w-32 rounded-lg border border-zinc-300 px-3 text-lg tabular-nums" aria-label="ราคา" />
          <input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="บาร์โค้ด (ถ้ามี · สแกนได้)"
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3" aria-label="บาร์โค้ด" />
        </div>
        <button disabled={saving} className="min-h-12 rounded-lg bg-brand font-bold text-white disabled:opacity-40">เพิ่ม</button>
      </form>
      {msg && <p role="status" className={`rounded p-2 text-sm ${msg.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}`}>{msg.text}</p>}
      <ul className="flex flex-col">
        {items.length === 0 && <li className="py-4 text-center text-zinc-500">ยังไม่มีสินค้าของร้าน</li>}
        {items.map((it) => (
          <li key={it.id} className={`flex flex-col gap-1 border-b border-zinc-100 py-2 ${it.status === "inactive" ? "opacity-50" : ""}`}>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{it.name}</div>
                <div className="text-xs text-zinc-500">{it.barcode ? `บาร์โค้ด ${it.barcode}` : "ไม่มีบาร์โค้ด (ค้นหาด้วยชื่อ)"}{it.status === "inactive" && " · เลิกขายแล้ว"}</div>
              </div>
              <button onClick={() => { setEditId(it.id); setEditPrice(String(it.retail_price)); }}
                className="min-h-12 min-w-20 rounded-lg px-2 text-right text-xl font-bold tabular-nums ring-1 ring-zinc-200">
                {baht(it.retail_price)}
              </button>
            </div>
            {editId === it.id && (
              <div className="flex flex-wrap gap-2 rounded-lg bg-zinc-50 p-2">
                <input value={editPrice} onChange={(e) => setEditPrice(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" autoFocus
                  className="min-h-12 w-28 rounded-lg border border-zinc-300 px-3 text-xl tabular-nums" aria-label={`ราคาใหม่ ${it.name}`} />
                <button onClick={() => Number(editPrice) > 0 && update(it.id, { retail_price: Number(editPrice) })} disabled={saving}
                  className="min-h-12 rounded-lg bg-brand px-4 font-bold text-white">บันทึกราคา</button>
                <button onClick={() => update(it.id, { status: it.status === "active" ? "inactive" : "active" })} disabled={saving}
                  className="min-h-12 rounded-lg px-3 ring-1 ring-zinc-300">{it.status === "active" ? "เลิกขาย" : "กลับมาขาย"}</button>
                <button onClick={() => setEditId(null)} className="min-h-12 px-2 text-zinc-600">ปิด</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
