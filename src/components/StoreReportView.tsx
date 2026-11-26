import { baht, dateTimeTh, dayTh, num, POS_PAY_METHOD } from "@/lib/labels";

// ผลจาก RPC store_report (บิลที่ยกเลิกไม่นับ · ของ P1 แยกจากของร้านเอง)
export type StoreReport = {
  from: string;
  to: string;
  totals: {
    bills: number; sales: number; avg_bill: number; units: number;
    p1_sales: number; p1_units: number; p1_wholesale: number; own_sales: number;
  };
  voids: { count: number; amount: number };
  methods: Record<string, { bills: number; amount: number }>;
  daily: { date: string; sales: number; bills: number; p1_sales: number }[];
  hourly: { hour: number; bills: number; sales: number }[];
  top_items: { owner: string; name: string; size_desc: string | null; qty: number; sales: number; gross: number | null }[];
  credit: {
    outstanding: number; customers_owing: number; overdue_customers: number; oldest_open_days: number | null;
    new_credit: number; repaid: number; repaid_cash: number;
  } | null;
  day_closes: { id: string; business_date: string; expected_cash: number; counted_cash: number; cash_diff: number; note: string | null; created_at: string }[];
};

function Bar({ value, max, label, sub }: { value: number; max: number; label: string; sub: string }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-20 shrink-0 text-zinc-600">{label}</span>
      <div className="h-5 flex-1 rounded bg-zinc-100">
        <div className="h-5 rounded bg-brand" style={{ width: `${w}%` }} />
      </div>
      <span className="w-24 shrink-0 text-right tabular-nums">{sub}</span>
    </div>
  );
}

function Card({ title, value, note, tone = "plain" }: { title: string; value: string; note?: string; tone?: "plain" | "brand" | "warn" }) {
  const bg = tone === "brand" ? "bg-brand-soft" : tone === "warn" ? "bg-orange-50 ring-1 ring-orange-200" : "bg-zinc-50";
  return (
    <div className={`rounded-xl p-3 ${bg}`}>
      <div className="text-sm text-zinc-600">{title}</div>
      <div className="text-2xl font-bold tabular-nums">{value}</div>
      {note && <div className="text-xs text-zinc-500">{note}</div>}
    </div>
  );
}

// รายงานร้าน — ตัวเลขเป็นบาท/ชิ้น/บิลเท่านั้น (ไม่แสดง % ผลตอบแทน · กติกาข้อ 2)
export function StoreReportView({ report: r, showCreditNames = false }: { report: StoreReport; showCreditNames?: boolean }) {
  const t = r.totals;
  const gross = Number(t.p1_sales) - Number(t.p1_wholesale);
  const multiDay = r.daily.length > 1;
  const maxDay = Math.max(0, ...r.daily.map((d) => Number(d.sales)));
  const maxHour = Math.max(0, ...r.hourly.map((h) => Number(h.sales)));
  const hours = r.hourly.filter((h) => Number(h.bills) > 0);
  const methods = Object.entries(r.methods);
  const maxMethod = Math.max(0, ...methods.map(([, m]) => Number(m.amount)));

  return (
    <div className="flex flex-col gap-4">
      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Card title="ยอดขายรวม (บาท)" value={baht(t.sales)} note={`${num(t.bills)} บิล · ${num(t.units)} ชิ้น`} tone="brand" />
        <Card title="เฉลี่ยต่อบิล (บาท)" value={baht(t.avg_bill)} />
        <Card title="ของ P1 (ฝากขาย)" value={baht(t.p1_sales)} note={`${num(t.p1_units)} ชิ้น`} />
        <Card title="ของร้านเอง" value={baht(t.own_sales)} note="ไม่นับในยอดนำส่ง P1" />
      </section>

      <section className="grid grid-cols-2 gap-2">
        <Card title="ต้องนำส่ง P1 (ราคาส่ง)" value={baht(t.p1_wholesale)} note="ของ P1 ที่ขายได้ในช่วงนี้" />
        <Card title="กำไรขั้นต้นของร้าน (ของ P1)" value={baht(gross)} note="ขายปลีก − ราคาส่ง · บาท" tone="brand" />
      </section>

      {Number(r.voids.count) > 0 && (
        <p className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900 ring-1 ring-orange-200">
          ยกเลิกบิล {num(r.voids.count)} บิล · ฿{baht(r.voids.amount)} (ไม่นับในยอดขาย)
        </p>
      )}

      <section className="flex flex-col gap-1">
        <h3 className="font-bold">แยกตามวิธีชำระ</h3>
        {methods.length === 0 && <p className="text-sm text-zinc-500">ยังไม่มีบิลในช่วงนี้</p>}
        {methods.map(([k, m]) => (
          <Bar key={k} label={POS_PAY_METHOD[k] ?? k} value={Number(m.amount)} max={maxMethod} sub={`฿${baht(m.amount)} · ${num(m.bills)}`} />
        ))}
      </section>

      {multiDay && (
        <section className="flex flex-col gap-1">
          <h3 className="font-bold">ยอดขายรายวัน</h3>
          {r.daily.map((d) => (
            <Bar key={d.date} label={dayTh(d.date)} value={Number(d.sales)} max={maxDay} sub={`฿${baht(d.sales)}`} />
          ))}
        </section>
      )}

      <section className="flex flex-col gap-1">
        <h3 className="font-bold">ช่วงเวลาขายดี</h3>
        {hours.length === 0 && <p className="text-sm text-zinc-500">ยังไม่มีบิลในช่วงนี้</p>}
        {hours.map((h) => (
          <Bar key={h.hour} label={`${String(h.hour).padStart(2, "0")}:00`} value={Number(h.sales)} max={maxHour}
            sub={`฿${baht(h.sales)} · ${num(h.bills)}`} />
        ))}
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="font-bold">สินค้าขายดี 10 อันดับ</h3>
        <ol className="flex flex-col">
          {r.top_items.length === 0 && <li className="text-sm text-zinc-500">ยังไม่มีสินค้าที่ขายได้</li>}
          {r.top_items.map((it, i) => (
            <li key={`${it.owner}-${it.name}-${i}`} className="flex items-center gap-2 border-b border-zinc-100 py-1.5">
              <span className="w-6 text-right text-sm text-zinc-500">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate">
                  {it.name} <span className="text-sm text-zinc-500">{it.size_desc}</span>
                  {it.owner === "store" && <span className="ml-1 rounded bg-zinc-100 px-1 text-xs text-zinc-600">ของร้าน</span>}
                </div>
                <div className="text-xs text-zinc-500">
                  {num(it.qty)} ชิ้น{it.gross != null && ` · กำไรขั้นต้น ฿${baht(it.gross)}`}
                </div>
              </div>
              <span className="tabular-nums font-semibold">฿{baht(it.sales)}</span>
            </li>
          ))}
        </ol>
      </section>

      {r.credit && (
        <section className="flex flex-col gap-2">
          <h3 className="font-bold">เงินเชื่อ {showCreditNames ? "" : <span className="text-sm font-normal text-zinc-500">(ยอดรวม · ชื่อลูกค้าเห็นเฉพาะเจ้าของร้าน)</span>}</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Card title="ค้างรับทั้งหมด" value={baht(r.credit.outstanding)} note={`${num(r.credit.customers_owing)} คน`}
              tone={Number(r.credit.outstanding) > 0 ? "warn" : "plain"} />
            <Card title="ค้างเกินกำหนด" value={`${num(r.credit.overdue_customers)} คน`}
              note={r.credit.oldest_open_days != null ? `บิลค้างนานสุด ${num(r.credit.oldest_open_days)} วัน` : undefined} />
            <Card title="ขายเชื่อในช่วงนี้" value={baht(r.credit.new_credit)} />
            <Card title="รับชำระในช่วงนี้" value={baht(r.credit.repaid)} />
          </div>
          <p className="text-xs text-zinc-500">บิลเชื่อนับเป็นยอดขายแล้ว ร้านนำส่ง P1 ตามปกติ (ร้านรับความเสี่ยงหนี้ · SD-05)</p>
        </section>
      )}

      {r.day_closes.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="font-bold">การปิดยอดประจำวัน</h3>
          <ul className="text-sm">
            {r.day_closes.map((c) => (
              <li key={c.id} className="flex flex-wrap gap-x-3 border-b border-zinc-100 py-1">
                <span className="font-medium">{dayTh(c.business_date)}</span>
                <span>นับได้ ฿{baht(c.counted_cash)}</span>
                <span className={Number(c.cash_diff) === 0 ? "text-emerald-700" : "text-orange-700"}>
                  {Number(c.cash_diff) === 0 ? "ตรง" : `ส่วนต่าง ${Number(c.cash_diff) > 0 ? "+" : ""}${baht(c.cash_diff)}`}
                </span>
                <span className="text-zinc-500">{dateTimeTh(c.created_at)}</span>
                {c.note && <span className="text-zinc-500">· {c.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
