import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { StoreReportView, type StoreReport } from "@/components/StoreReportView";
import { RANGES, reportRange } from "@/lib/pos/report";
import { loadPosPage, PosFrame } from "../PosFrame";

// รายงานร้าน: ยอดขาย · วิธีชำระ · รายวัน · ช่วงเวลา · สินค้าขายดี · เงินเชื่อ · การปิดยอดวัน
export default function ReportPage(props: PageProps<"/pos/report">) {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลดรายงาน…</p>}>
      <Loader {...props} />
    </Suspense>
  );
}

async function Loader({ searchParams }: PageProps<"/pos/report">) {
  await connection();
  const range = reportRange((await searchParams).range);
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("store_report", { p_store_id: owner.store.id, p_from: range.from, p_to: range.to });
  if (error) throw new Error(error.message);

  return (
    <PosFrame owner={owner} active="report" pendingReceipts={pendingReceipts}>
      <div className="flex flex-col gap-3 p-3 pb-8">
        <nav className="grid grid-cols-3 gap-2" aria-label="ช่วงรายงาน">
          {RANGES.map((r) => (
            <Link key={r.key} href={`/pos/report?range=${r.key}`} aria-current={range.key === r.key ? "page" : undefined}
              className={`flex min-h-12 items-center justify-center rounded-lg font-semibold ${range.key === r.key ? "bg-brand text-white" : "bg-brand-soft text-brand-dark"}`}>
              {r.label}
            </Link>
          ))}
        </nav>
        <div className="grid grid-cols-2 gap-2">
          <Link href="/pos/day-close" className="flex min-h-12 items-center justify-center rounded-lg border border-brand text-brand">ปิดยอดประจำวัน</Link>
          <Link href="/pos/bills" className="flex min-h-12 items-center justify-center rounded-lg border border-brand text-brand">ดูบิลขาย</Link>
        </div>
        {data ? <StoreReportView report={data as StoreReport} showCreditNames /> : <p className="text-zinc-500">ไม่มีข้อมูล</p>}
      </div>
    </PosFrame>
  );
}
