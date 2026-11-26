import { Suspense } from "react";
import { connection } from "next/server";
import { loadPosPage, PosFrame } from "../PosFrame";
import { SettleScreen, type StoreCycle } from "./SettleScreen";

// POS · ยอดนำส่งเงินให้ P1 (ขายเท่าไรนำส่งเท่านั้น · ตามราคาส่งของที่ขายได้จริง)
export default function SettlePage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("store_cycle", { p_store_id: owner.store.id });
  if (error) throw new Error(error.message);
  return (
    <PosFrame owner={owner} active="settle" pendingReceipts={pendingReceipts}>
      <SettleScreen cycle={data as StoreCycle} />
    </PosFrame>
  );
}
