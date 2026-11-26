import { Suspense } from "react";
import { connection } from "next/server";
import { todayBkk } from "@/lib/labels";
import { loadPosPage, PosFrame } from "../PosFrame";
import { DayCloseForm, type DaySummary } from "./DayCloseForm";

// ปิดยอดประจำวัน: เงินสดที่ควรมี = เงินทอนตั้งต้น + ขายเงินสด + รับชำระเชื่อเป็นเงินสด
export default function DayClosePage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("day_cash_summary", { p_store_id: owner.store.id, p_day: todayBkk() });
  if (error) throw new Error(error.message);
  return (
    <PosFrame owner={owner} active="more" pendingReceipts={pendingReceipts}>
      <DayCloseForm storeId={owner.store.id} storeName={owner.store.name} summary={data as DaySummary} />
    </PosFrame>
  );
}
