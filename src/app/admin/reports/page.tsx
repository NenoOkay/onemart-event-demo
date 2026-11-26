import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { StoreReportView, type StoreReport } from "@/components/StoreReportView";
import { RANGES, reportRange } from "@/lib/pos/report";
import { AdminFrame, loadAdmin } from "../AdminFrame";

// รายงานร้าน (มุม P1/ผู้บริหาร) — ข้อมูลชุดเดียวกับที่ร้านเห็นบน POS · เงินเชื่อเห็นเป็นยอดรวม ไม่มีชื่อลูกค้า (SD-05)
export default function AdminReportsPage(props: PageProps<"/admin/reports">) {
  return (
    <Suspense fallback={<p className="p-6 text-zinc-500">กำลังโหลด…</p>}>
      <Loader {...props} />
    </Suspense>
  );
}

async function Loader({ searchParams }: PageProps<"/admin/reports">) {
  await connection();
  const sp = await searchParams;
  const range = reportRange(sp.range);
  const { supabase, me, overview: o } = await loadAdmin();
  const store = o.stores.find((s) => s.code === sp.store) ?? o.stores[0];
  const { data, error } = store
    ? await supabase.rpc("store_report", { p_store_id: store.id, p_from: range.from, p_to: range.to })
    : { data: null, error: null };
  if (error) throw new Error(error.message);
  const href = (code: string, r: string) => `/admin/reports?store=${encodeURIComponent(code)}&range=${r}`;

  return (
    <AdminFrame me={me} active="reports">
      <div className="flex flex-wrap gap-2" aria-label="เลือกร้าน">
        {o.stores.map((s) => (
          <Link key={s.id} href={href(s.code, range.key)} aria-current={s.id === store?.id ? "page" : undefined}
            className={`flex min-h-12 items-center rounded-lg px-4 ${s.id === store?.id ? "bg-brand-dark text-white" : "ring-1 ring-zinc-300"}`}>
            {s.name}
          </Link>
        ))}
      </div>
      <div className="flex gap-2" aria-label="ช่วงรายงาน">
        {RANGES.map((r) => (
          <Link key={r.key} href={href(store?.code ?? "", r.key)} aria-current={range.key === r.key ? "page" : undefined}
            className={`flex min-h-12 items-center rounded-lg px-4 font-semibold ${range.key === r.key ? "bg-brand text-white" : "bg-brand-soft text-brand-dark"}`}>
            {r.label}
          </Link>
        ))}
      </div>
      {data ? <StoreReportView report={data as StoreReport} /> : <p className="text-zinc-500">ยังไม่มีร้านที่เปิด</p>}
    </AdminFrame>
  );
}
