"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { demoQrSvg } from "@/lib/pos/demoQr";
import { baht, dateTh, num, ROUND_STORE_STATUS } from "@/lib/labels";

type Round = {
  id: string; round_no: number; status: string; received_at: string | null; closed_at: string | null; paid_at: string | null;
  due: number; paid: number; pending: number; balance: number; retail_total: number | null;
};
export type StoreCycle = {
  since_last_close: { from: string | null; retail: number; wholesale: number; bills: number };
  rounds: Round[];
};

export function SettleScreen({ cycle }: { cycle: StoreCycle }) {
  const s = cycle.since_last_close;
  return (
    <section className="flex flex-col gap-3 p-3 pb-8">
      <div className="rounded-xl bg-brand-soft p-3">
        <div className="text-sm text-brand-dark">
          ยอดขายตั้งแต่ปิดยอดครั้งก่อน{s.from ? ` (${dateTh(s.from)})` : ""} · {num(s.bills)} บิล
        </div>
        <div className="mt-1 grid grid-cols-3 gap-2 text-center">
          <Stat label="ขายปลีก" value={s.retail} />
          <Stat label="ต้องนำส่ง*" value={s.wholesale} />
          <Stat label="กำไรขั้นต้นร้าน" value={Number(s.retail) - Number(s.wholesale)} />
        </div>
        <p className="mt-2 text-xs text-brand-dark">
          * ตามราคาส่งของที่ขายได้ · ยังเป็นตัวเลขประมาณจนกว่า P1 ปิดยอดรอบ · กำไรขั้นต้น = ขายปลีก − ราคาส่ง (ก่อนค่าใช้จ่ายร้าน)
        </p>
      </div>

      <h2 className="pt-2 text-lg font-bold">รอบของร้าน</h2>
      {cycle.rounds.length === 0 && <p className="text-zinc-500">ยังไม่มีรอบ</p>}
      {cycle.rounds.map((r) => <RoundCard key={r.id} round={r} />)}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-xs text-brand-dark">{label}</div>
      <div className="text-lg font-bold tabular-nums text-brand">{baht(value)}</div>
    </div>
  );
}

function RoundCard({ round: r }: { round: Round }) {
  const router = useRouter();
  const remaining = Math.max(0, Number(r.balance) - Number(r.pending));
  const [amount, setAmount] = useState(remaining.toFixed(2));
  const [method, setMethod] = useState<"promptpay" | "transfer" | "cash">("promptpay");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qrSvg = useMemo(() => demoQrSvg(), []);
  const canPay = r.status === "closed" && remaining > 0;

  async function submit() {
    setSaving(true);
    setMsg(null);
    const { error } = await createClient().rpc("submit_store_payment", {
      p_round_store_id: r.id, p_amount: Number(amount), p_method: method,
    });
    setSaving(false);
    if (error) { setMsg({ ok: false, text: error.message }); return; }
    setMsg({ ok: true, text: `แจ้งนำส่ง ${baht(amount)} บาทแล้ว — รอฝ่ายบัญชี P1 ยืนยัน` });
    setOpen(false);
    router.refresh();
  }

  return (
    <article className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-bold">รอบที่ {r.round_no}</h3>
          <p className="text-sm text-zinc-500">
            รับของ {dateTh(r.received_at)}{r.closed_at && ` · ปิดยอด ${dateTh(r.closed_at)}`}{r.paid_at && ` · นำส่งครบ ${dateTh(r.paid_at)}`}
          </p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
          r.status === "paid" ? "bg-emerald-100 text-emerald-900" : r.status === "closed" ? "bg-orange-100 text-orange-900" : "bg-zinc-100 text-zinc-700"
        }`}>{ROUND_STORE_STATUS[r.status] ?? r.status}</span>
      </header>

      {r.status === "closed" || r.status === "paid" ? (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <dt className="text-zinc-500">ขายปลีกในรอบ</dt><dd className="text-right tabular-nums">{baht(r.retail_total)}</dd>
          <dt className="text-zinc-500">ต้องนำส่ง</dt><dd className="text-right tabular-nums">{baht(r.due)}</dd>
          <dt className="text-zinc-500">ยืนยันรับแล้ว</dt><dd className="text-right tabular-nums">{baht(r.paid)}</dd>
          {Number(r.pending) > 0 && (<><dt className="text-zinc-500">รอบัญชียืนยัน</dt><dd className="text-right tabular-nums">{baht(r.pending)}</dd></>)}
          <dt className="font-semibold">คงค้าง</dt><dd className="text-right text-lg font-bold tabular-nums">{baht(r.balance)}</dd>
        </dl>
      ) : (
        <p className="text-sm text-zinc-600">กำลังขาย — P1 จะปิดยอดตามบิลที่ขายได้จริงเมื่อครบรอบ</p>
      )}

      {msg && <p role="status" className={`rounded p-2 text-sm ${msg.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}`}>{msg.text}</p>}

      {canPay && !open && (
        <button onClick={() => { setAmount(remaining.toFixed(2)); setOpen(true); }}
          className="min-h-12 rounded-lg bg-brand font-semibold text-white">แจ้งนำส่งเงิน {baht(remaining)} บาท</button>
      )}
      {canPay && open && (
        <div className="flex flex-col gap-2 rounded-lg bg-zinc-50 p-2">
          <div className="grid grid-cols-3 gap-1">
            {(["promptpay", "transfer", "cash"] as const).map((m) => (
              <button key={m} onClick={() => setMethod(m)}
                className={`min-h-12 rounded-lg text-sm font-semibold ${method === m ? "bg-brand text-white" : "bg-white ring-1 ring-zinc-300"}`}>
                {m === "promptpay" ? "PromptPay" : m === "transfer" ? "โอนเงิน" : "เงินสด"}
              </button>
            ))}
          </div>
          {method === "promptpay" && (
            <div className="flex flex-col items-center gap-1">
              <div className="w-40 opacity-60" dangerouslySetInnerHTML={{ __html: qrSvg }} />
              <p className="text-xs font-semibold text-orange-800">ภาพตัวอย่าง — สแกนจ่ายไม่ได้</p>
            </div>
          )}
          <label className="flex items-center gap-2">
            <span className="text-sm">จำนวนเงิน</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              className="min-h-12 flex-1 rounded-lg border border-zinc-300 px-3 text-right text-xl font-semibold tabular-nums" />
          </label>
          <div className="flex gap-2">
            <button onClick={() => setOpen(false)} className="min-h-12 flex-1 rounded-lg border border-zinc-300">ยกเลิก</button>
            <button onClick={submit} disabled={saving || !(Number(amount) > 0)}
              className="min-h-12 flex-[2] rounded-lg bg-brand font-bold text-white disabled:opacity-40">
              {saving ? "กำลังส่ง…" : "ยืนยันว่านำส่งแล้ว"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
