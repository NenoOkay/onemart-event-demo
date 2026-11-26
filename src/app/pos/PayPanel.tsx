"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatBaht, toSatang, type CartLine, type SaleLineInput } from "@/lib/pos/cart";
import { demoQrSvg } from "@/lib/pos/demoQr";

type Method = "cash" | "promptpay_demo" | "credit";

type Customer = { id: string; nickname: string; credit_limit: number | null; balance: number; status: string };

const DUE_DAYS = [0, 7, 15, 30]; // 0 = ไม่กำหนดวันครบกำหนด (ร้านเลือกเอง)

function dueDate(days: number): string | null {
  if (!days) return null;
  return new Date(Date.now() + 7 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

const NOTES = [20, 50, 100, 500, 1000];

// เลขที่บิลจากเครื่อง: รหัสร้าน-ปีเดือนวัน-เวลา-สุ่ม 2 ตัว (เวลาไทย) · ใช้กันบันทึกซ้ำเมื่อกดส่งใหม่
function newBillNo(storeCode: string): string {
  const d = new Date(Date.now() + 7 * 3600_000).toISOString(); // 2026-10-30T14:23:05.000Z
  const ymd = d.slice(2, 10).replaceAll("-", ""), hms = d.slice(11, 19).replaceAll(":", "");
  const rnd = Math.floor(Math.random() * 36 * 36).toString(36).toUpperCase().padStart(2, "0");
  return `${storeCode}-${ymd}-${hms}-${rnd}`;
}

// บิลที่กำลังรับเงินเก็บไว้ในเครื่อง: ถ้าแอปปิดกลางทางแล้วกลับมาด้วยตะกร้าเดิม ใช้เลขบิลเดิม (ไม่บันทึกซ้ำ)
function pendingBillNo(storeId: string, storeCode: string, lines: CartLine[]): string {
  const key = `onemart.pending.${storeId}`, cart = JSON.stringify(lines);
  if (!lines.length) return ""; // ตะกร้าถูกล้างหลังบันทึกสำเร็จ
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved?.cart === cart && typeof saved.billNo === "string") return saved.billNo;
    const billNo = newBillNo(storeCode);
    localStorage.setItem(key, JSON.stringify({ billNo, cart }));
    return billNo;
  } catch {
    return newBillNo(storeCode);
  }
}

export function PayPanel({
  store, lines, saleLines, totalSatang, onBack, onPaid,
}: {
  store: { id: string; code: string };
  lines: CartLine[];
  saleLines: SaleLineInput[];
  totalSatang: number;
  onBack: () => void;
  onPaid: () => void;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<Method>("cash");
  const [received, setReceived] = useState(0); // สตางค์
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const billNo = useMemo(() => pendingBillNo(store.id, store.code, lines), [store.id, store.code, lines]);
  const qrSvg = useMemo(() => demoQrSvg(), []);

  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [custQuery, setCustQuery] = useState("");
  const [days, setDays] = useState(0);

  // เงินเชื่อ: โหลดรายชื่อลูกค้าของร้าน (RLS: เจ้าของร้านเท่านั้น) เมื่อเลือกวิธีนี้ครั้งแรก
  useEffect(() => {
    if (method !== "credit" || customers) return;
    createClient().rpc("credit_customers", { p_store_id: store.id }).then(({ data }) =>
      setCustomers(((data as Customer[] | null) ?? []).filter((c) => c.status === "active")));
  }, [method, customers, store.id]);

  async function addCustomer() {
    const nickname = custQuery.trim();
    if (!nickname) return;
    const { data, error } = await createClient().from("store_customer")
      .insert({ store_id: store.id, nickname }).select("id, nickname, credit_limit, status").single();
    if (error) { setError(error.code === "23505" ? "มีชื่อนี้ในร้านแล้ว" : error.message); return; }
    setCustomers((c) => [...(c ?? []), { ...data, balance: 0 }]);
    setCustomerId(data.id);
    setCustQuery("");
  }

  const customer = customers?.find((c) => c.id === customerId) ?? null;
  const overLimit = !!customer && customer.credit_limit != null
    && toSatang(Number(customer.balance)) + totalSatang > toSatang(Number(customer.credit_limit));
  const shownCustomers = (customers ?? []).filter((c) => !custQuery.trim() || c.nickname.includes(custQuery.trim())).slice(0, 8);

  const change = received - totalSatang;
  const canPay = method === "promptpay_demo" || (method === "cash" && received >= totalSatang)
    || (method === "credit" && !!customer && !overLimit);

  async function pay() {
    setSaving(true);
    setError(null);
    const { data, error } = await createClient().rpc("create_pos_sale", {
      p_store_id: store.id,
      p_external_txn_id: billNo,
      p_payment_method: method,
      p_cash_received: method === "cash" ? received / 100 : null,
      p_lines: saleLines,
      ...(method === "credit" ? { p_customer_id: customerId, p_due_date: dueDate(days) } : {}),
    });
    const sale = Array.isArray(data) ? data[0] : null;
    if (error || !sale) {
      setSaving(false);
      setError(error?.message.includes("Failed to fetch")
        ? "บันทึกไม่สำเร็จ — ตรวจเน็ตแล้วกดอีกครั้ง (ไม่บันทึกซ้ำ)"
        : `บันทึกไม่สำเร็จ: ${error?.message ?? "ไม่ทราบสาเหตุ"}`);
      return;
    }
    try { localStorage.removeItem(`onemart.pending.${store.id}`); } catch { /* ไม่มีที่เก็บก็ไม่เป็นไร */ }
    onPaid();
    router.push(`/pos/receipt/${sale.sale_id}?new=1`);
  }

  return (
    <section className="flex flex-1 flex-col gap-3 px-3 pb-6 pt-3" aria-label="รับเงิน">
      <div className="flex items-center justify-between">
        <button onClick={onBack} disabled={saving} className="min-h-12 px-2 text-brand">← แก้ตะกร้า</button>
        <span className="text-xs text-zinc-500">{billNo}</span>
      </div>

      <div className="text-center">
        <div className="text-sm text-zinc-500">ยอดที่ต้องชำระ (บาท)</div>
        <div className="text-5xl font-bold tabular-nums">{formatBaht(totalSatang)}</div>
      </div>

      <div className="grid grid-cols-3 gap-2" role="tablist">
        {([["cash", "เงินสด"], ["promptpay_demo", "PromptPay (ตัวอย่าง)"], ["credit", "เงินเชื่อ"]] as const).map(([m, label]) => (
          <button
            key={m}
            role="tab"
            aria-selected={method === m}
            onClick={() => setMethod(m)}
            className={`min-h-12 rounded-lg font-semibold ${method === m ? "bg-brand text-white" : "bg-brand-soft text-brand-dark"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {method === "credit" ? (
        <div className="flex flex-col gap-2">
          <input value={custQuery} onChange={(e) => setCustQuery(e.target.value)} placeholder="ค้นหา / ชื่อลูกค้าใหม่"
            className="min-h-12 rounded-lg border border-zinc-300 px-3 text-lg" aria-label="ลูกค้าเงินเชื่อ" />
          {customers === null && <p className="text-sm text-zinc-500">กำลังโหลดลูกค้า…</p>}
          <div className="grid grid-cols-2 gap-2">
            {shownCustomers.map((c) => (
              <button key={c.id} onClick={() => setCustomerId(c.id)}
                className={`flex min-h-12 flex-col items-start justify-center rounded-lg px-3 text-left ${customerId === c.id ? "bg-brand text-white" : "bg-zinc-50 ring-1 ring-zinc-200"}`}>
                <span className="font-semibold">{c.nickname}</span>
                <span className="text-xs">ค้าง ฿{formatBaht(toSatang(Number(c.balance)))}{c.credit_limit != null && ` / วงเงิน ${formatBaht(toSatang(Number(c.credit_limit)))}`}</span>
              </button>
            ))}
            {custQuery.trim() && !customers?.some((c) => c.nickname === custQuery.trim()) && (
              <button onClick={addCustomer} className="min-h-12 rounded-lg border border-dashed border-brand px-3 text-brand">
                + เพิ่ม “{custQuery.trim()}”
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-zinc-600">ครบกำหนด</span>
            {DUE_DAYS.map((d) => (
              <button key={d} onClick={() => setDays(d)}
                className={`min-h-10 rounded-full px-3 ${days === d ? "bg-brand text-white" : "bg-zinc-100"}`}>
                {d ? `${d} วัน` : "ไม่กำหนด"}
              </button>
            ))}
          </div>
          {overLimit && <p className="rounded bg-orange-100 px-3 py-2 text-sm text-orange-900">เกินวงเงินที่ร้านตั้งไว้ให้ลูกค้ารายนี้</p>}
          <p className="text-xs text-zinc-500">บิลเชื่อนับเป็นยอดขายแล้ว ร้านยังนำส่ง P1 ตามปกติ · ชื่อลูกค้าเห็นเฉพาะเจ้าของร้าน</p>
        </div>
      ) : method === "cash" ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            {NOTES.map((n) => (
              <button key={n} onClick={() => setReceived((r) => r + toSatang(n))}
                className="min-h-14 rounded-lg bg-accent-soft text-xl font-semibold ring-1 ring-accent-line active:bg-accent-line">
                +{n}
              </button>
            ))}
            <button onClick={() => setReceived(totalSatang)}
              className="min-h-14 rounded-lg bg-zinc-100 text-lg font-semibold active:bg-zinc-300">พอดี</button>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2">
            <span className="text-zinc-600">รับเงิน</span>
            <span className="text-3xl font-semibold tabular-nums">{formatBaht(received)}</span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2">
            <span className="text-zinc-600">เงินทอน</span>
            <span className={`text-3xl font-bold tabular-nums ${change < 0 ? "text-zinc-400" : "text-brand"}`}>
              {change < 0 ? `ขาดอีก ${formatBaht(-change)}` : formatBaht(change)}
            </span>
          </div>
          {received > 0 && (
            <button onClick={() => setReceived(0)} className="min-h-12 self-start px-2 text-sm text-red-700">ล้างจำนวนรับเงิน</button>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div className="relative">
            <div className="opacity-60" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="[transform:rotate(-12deg)] rounded bg-red-600 px-3 py-1 text-lg font-bold text-white shadow">
                ตัวอย่าง · สแกนจ่ายไม่ได้
              </span>
            </div>
          </div>
          <p className="text-center text-sm text-zinc-500">ภาพตัวอย่างเพื่อการสาธิต — ไม่มีการรับเงินจริง</p>
        </div>
      )}

      {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-700">{error}</p>}

      <button
        onClick={pay}
        disabled={!canPay || saving}
        className="mt-auto min-h-16 rounded-xl bg-brand text-2xl font-bold text-white active:bg-brand-dark disabled:opacity-40"
      >
        {saving ? "กำลังบันทึก…" : method === "cash" ? "รับเงินแล้ว · ออกใบเสร็จ"
          : method === "credit" ? (customer ? `บันทึกเชื่อ · ${customer.nickname}` : "เลือกลูกค้าก่อน") : "ได้รับเงินแล้ว"}
      </button>
    </section>
  );
}
