import { Suspense } from "react";
import { connection } from "next/server";
import { loadPosPage, PosFrame } from "../PosFrame";
import { ReceiveScreen, type PendingShipment } from "./ReceiveScreen";

// POS · ตรวจรับสินค้าฝากขาย (เจ้าของร้านลงนามรับมอบ · กรรมสิทธิ์ยังเป็นของ P1)
export default function ReceivePage() {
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
  const shipments = ((data as { pending_shipments?: PendingShipment[] } | null)?.pending_shipments ?? []);
  return (
    <PosFrame owner={owner} active="receive" pendingReceipts={pendingReceipts}>
      <ReceiveScreen shipments={shipments} />
    </PosFrame>
  );
}
