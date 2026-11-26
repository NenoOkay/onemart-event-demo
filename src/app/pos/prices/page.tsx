import { Suspense } from "react";
import { connection } from "next/server";
import { loadPosPage, PosFrame } from "../PosFrame";
import { PriceBoard, type PriceRow } from "./PriceBoard";

// P5 · ราคาขายของร้าน — ร้านตั้งราคาเอง ระบบแค่แนะนำ (ราคาเก่าเก็บเป็น version ไม่แก้ทับ)
export default function PricesPage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("store_price_board", { p_store_id: owner.store.id });
  if (error) throw new Error(error.message);
  return (
    <PosFrame owner={owner} active="more" pendingReceipts={pendingReceipts}>
      <PriceBoard storeId={owner.store.id} rows={(data as PriceRow[] | null) ?? []} />
    </PosFrame>
  );
}
