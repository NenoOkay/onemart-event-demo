"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { baht, num } from "@/lib/labels";
import { COUNT_REASONS, type StockRow } from "@/lib/pos/stock";

type Entry = { counted: number; reason: string; note: string };

export function CountScreen({ storeId, rows }: { storeId: string; rows: StockRow[] }) {
  const router = useRouter();
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [query, setQuery] = useState("");
  const [closeCount, setCloseCount] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const touched = rows.filter((r) => entries[r.sku_id]);
  const missingReason = touched.filter((r) => entries[r.sku_id].counted < r.on_hand && !entries[r.sku_id].reason);
  const shown = query.trim()
    ? rows.filter((r) => `${r.name} ${r.sku_code}`.toLowerCase().includes(query.trim().toLowerCase()))
    : rows;

  function setCount(r: StockRow, v: number) {
    setEntries((e) => ({
      ...e,
      [r.sku_id]: { ...(e[r.sku_id] ?? { reason: "", note: "" }), counted: Math.max(0, v) },
    }));
  }
  function patch(id: string, p: Partial<Entry>) {
    setEntries((e) => ({ ...e, [id]: { ...e[id], ...p } }));
  }

  async function submit() {
    if (!touched.length) { setError("ยังไม่ได้นับสินค้ารายการใด"); return; }
    if (missingReason.length) { setError(`เลือกเหตุผลของส่วนต่างให้ครบ (${missingReason.length} รายการ)`); return; }
    setSaving(true);
    setError(null);
    const { data, error } = await createClient().rpc("submit_stock_count", {
      p_store_id: storeId,
      p_count_type: closeCount ? "close" : "daily",
      p_lines: touched.map((r) => ({
        sku_id: r.sku_id, counted: entries[r.sku_id].counted,
        reason: entries[r.sku_id].reason || null, note: entries[r.sku_id].note || null,
      })),
    });
    setSaving(false);
    if (error) { setError(error.message); return; }
    const res = data as { adjusted_lines: number; damage_loss_due: number };
    setResult(
      `บันทึกการนับ ${num(touched.length)} รายการ · ปรับยอด ${num(res.adjusted_lines)} รายการ` +
        (Number(res.damage_loss_due) > 0 ? ` · ของเสีย/หายตั้งเป็นยอดนำส่ง ${baht(res.damage_loss_due)} บาท` : ""),
    );
    setEntries({});
    router.refresh();
  }

  if (result) {
    return (
      <section className="flex flex-col gap-3 p-4">
        <p role="status" className="rounded-lg bg-emerald-100 p-3 text-emerald-900">{result}</p>
        <Link href="/pos/stock" className="flex min-h-12 items-center justify-center rounded-lg bg-brand font-semibold text-white">กลับไปหน้าสต๊อก</Link>
        <button onClick={() => setResult(null)} className="min-h-12 rounded-lg border border-zinc-300">นับต่อ</button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-2 px-3 pb-36 pt-3">
      <p className="text-sm text-zinc-600">นับของจริงบนชั้น แล้วใส่จำนวนที่นับได้ · ไม่ต้องนับครบทุกรายการ</p>
      <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder="ค้นหาชื่อสินค้า"
        className="min-h-12 rounded-lg border border-zinc-300 px-3 text-lg" />
      <ul className="flex flex-col">
        {shown.map((r) => {
          const e = entries[r.sku_id];
          const diff = e ? e.counted - r.on_hand : 0;
          return (
            <li key={r.sku_id} className="flex flex-col gap-1 border-b border-zinc-100 py-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name} <span className="text-sm text-zinc-500">{r.size_desc}</span></div>
                  <div className="text-sm text-zinc-500">
                    ในระบบ {num(r.on_hand)}
                    {e && diff !== 0 && (
                      <span className={`ml-2 font-semibold ${diff < 0 ? "text-orange-700" : "text-sky-700"}`}>
                        {diff > 0 ? "+" : ""}{num(diff)}
                      </span>
                    )}
                    {e && diff === 0 && <span className="ml-2 text-emerald-700">ตรง</span>}
                  </div>
                </div>
                <button aria-label={`ลด ${r.name}`} onClick={() => setCount(r, (e?.counted ?? r.on_hand) - 1)}
                  className="h-12 w-12 rounded-lg bg-zinc-100 text-2xl font-bold active:bg-zinc-300">−</button>
                <input
                  aria-label={`จำนวนนับ ${r.name}`}
                  inputMode="numeric"
                  value={e ? String(e.counted) : ""}
                  placeholder={String(r.on_hand)}
                  onChange={(ev) => {
                    const v = ev.target.value.replace(/\D/g, "");
                    if (v === "") setEntries((x) => { const n = { ...x }; delete n[r.sku_id]; return n; });
                    else setCount(r, Number(v));
                  }}
                  className="h-12 w-16 rounded-lg border border-zinc-300 text-center text-xl font-semibold tabular-nums"
                />
                <button aria-label={`เพิ่ม ${r.name}`} onClick={() => setCount(r, (e?.counted ?? r.on_hand) + 1)}
                  className="h-12 w-12 rounded-lg bg-zinc-100 text-2xl font-bold active:bg-zinc-300">+</button>
              </div>
              {e && diff < 0 && (
                <div className="flex flex-wrap gap-1">
                  {COUNT_REASONS.map((c) => (
                    <button key={c.value} onClick={() => patch(r.sku_id, { reason: c.value })}
                      className={`min-h-10 rounded-full px-3 text-sm ${e.reason === c.value ? "bg-orange-600 text-white" : "bg-orange-50 text-orange-900 ring-1 ring-orange-200"}`}>
                      {c.label}
                    </button>
                  ))}
                  {e.reason && (
                    <p className="w-full text-xs text-zinc-500">{COUNT_REASONS.find((c) => c.value === e.reason)?.note}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <footer className="fixed inset-x-0 bottom-0 border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-md flex-col gap-2 px-3 py-3">
          {error && <p role="alert" className="rounded bg-red-100 p-2 text-sm text-red-900">{error}</p>}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={closeCount} onChange={(e) => setCloseCount(e.target.checked)} className="h-5 w-5" />
            นับปิดรอบ (ก่อน P1 ปิดยอดและรอบส่งของถัดไป)
          </label>
          <button onClick={submit} disabled={saving || !touched.length}
            className="min-h-14 rounded-xl bg-brand text-xl font-bold text-white active:bg-brand-dark disabled:opacity-40">
            {saving ? "กำลังบันทึก…" : `ยืนยันยอดนับ ${num(touched.length)} รายการ`}
          </button>
        </div>
      </footer>
    </section>
  );
}
