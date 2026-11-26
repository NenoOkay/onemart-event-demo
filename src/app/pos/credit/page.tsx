import { Suspense } from "react";
import { connection } from "next/server";
import { todayBkk } from "@/lib/labels";
import { loadPosPage, PosFrame } from "../PosFrame";
import { CreditBook, type CreditCustomer } from "./CreditBook";

// ลูกค้าเงินเชื่อ (SD-05) — ชื่อลูกหนี้เห็นเฉพาะเจ้าของร้าน (RLS) · รับชำระทีละส่วน · ไม่แก้รายการเดิม
export default function CreditPage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("credit_customers", { p_store_id: owner.store.id });
  if (error) throw new Error(error.message);
  return (
    <PosFrame owner={owner} active="more" pendingReceipts={pendingReceipts}>
      <CreditBook storeId={owner.store.id} customers={(data as CreditCustomer[] | null) ?? []} today={todayBkk()} />
    </PosFrame>
  );
}
