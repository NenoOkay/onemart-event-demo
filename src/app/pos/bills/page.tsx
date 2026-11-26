import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { addDays, baht, dayTh, isYmd, num, POS_PAY_METHOD, todayBkk } from "@/lib/labels";
import { loadPosPage, PosFrame } from "../PosFrame";
import { VoidButton } from "./VoidButton";

type Bill = {
  id: string; bill_no: string; sold_at: string; payment_method: string; total_amount: number; units: number;
  own_amount: number; voided_at: string | null; void_reason: string | null; locked: boolean; customer: string | null;
};

const timeFmt = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });

// บิลขายรายวัน · พิมพ์ซ้ำ · ยกเลิกบิล (บิลกลับรายการ — บิลเดิมไม่ถูกแก้ · กติกาข้อ 6)
export default function BillsPage(props: PageProps<"/pos/bills">) {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลดบิล…</p>}>
      <Loader {...props} />
    </Suspense>
  );
}

async function Loader({ searchParams }: PageProps<"/pos/bills">) {
  await connection();
  const raw = (await searchParams).day;
  const today = todayBkk();
  const day = isYmd(raw) && raw <= today ? raw : today;
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("store_bills", { p_store_id: owner.store.id, p_day: day });
  if (error) throw new Error(error.message);
  const bills = (data as Bill[] | null) ?? [];
  const valid = bills.filter((b) => !b.voided_at);

  return (
    <PosFrame owner={owner} active="more" pendingReceipts={pendingReceipts}>
      <div className="flex items-center justify-between gap-2 px-3 pt-3">
        <Link href={`/pos/bills?day=${addDays(day, -1)}`} className="flex min-h-12 items-center px-3 text-brand">← ก่อนหน้า</Link>
        <div className="text-center">
          <div className="font-bold">{day === today ? "วันนี้" : dayTh(day)}</div>
          <div className="text-xs text-zinc-500">{num(valid.length)} บิล · ฿{baht(valid.reduce((a, b) => a + Number(b.total_amount), 0))}</div>
        </div>
        {day < today ? (
          <Link href={`/pos/bills?day=${addDays(day, 1)}`} className="flex min-h-12 items-center px-3 text-brand">ถัดไป →</Link>
        ) : <span className="w-20" />}
      </div>
      <ul className="flex flex-col px-3 pb-8 pt-2">
        {bills.length === 0 && <li className="py-6 text-center text-zinc-500">ไม่มีบิลในวันนี้</li>}
        {bills.map((b) => (
          <li key={b.id} className={`flex flex-col gap-1 border-b border-zinc-100 py-2 ${b.voided_at ? "opacity-60" : ""}`}>
            <div className="flex items-center gap-2">
              <Link href={`/pos/receipt/${b.id}`} className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="font-semibold tabular-nums">{timeFmt.format(new Date(b.sold_at))}</span>
                  <span className="truncate text-xs text-zinc-500">{b.bill_no}</span>
                </div>
                <div className="text-sm text-zinc-600">
                  {POS_PAY_METHOD[b.payment_method]}{b.customer && ` · ${b.customer}`} · {num(b.units)} ชิ้น
                  {Number(b.own_amount) > 0 && ` · ของร้าน ฿${baht(b.own_amount)}`}
                </div>
              </Link>
              <span className={`text-xl font-bold tabular-nums ${b.voided_at ? "line-through" : ""}`}>฿{baht(b.total_amount)}</span>
            </div>
            {b.voided_at ? (
              <p className="text-sm text-red-700">ยกเลิกแล้ว · {b.void_reason}</p>
            ) : b.locked ? (
              <p className="text-xs text-zinc-500">อยู่ในรอบที่ปิดยอดแล้ว — ยกเลิกต้องแจ้งฝ่ายบัญชี</p>
            ) : (
              <VoidButton saleId={b.id} amount={Number(b.total_amount)} />
            )}
          </li>
        ))}
      </ul>
    </PosFrame>
  );
}
