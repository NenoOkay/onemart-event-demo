import { Suspense } from "react";
import { connection } from "next/server";
import { loadPosPage, PosFrame } from "../PosFrame";
import { ItemManager, type StoreItem } from "./ItemManager";

// สินค้าของร้านเอง (SD-03 ทางเลือก ข) — ไม่ใช่ของ P1 · ไม่นับในยอดนำส่ง/ผลประโยชน์ · ไม่มีสต๊อกในระบบ
export default function ItemsPage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.from("store_item")
    .select("id, name, barcode, retail_price, status").eq("store_id", owner.store.id).order("status").order("name");
  if (error) throw new Error(error.message);
  return (
    <PosFrame owner={owner} active="more" pendingReceipts={pendingReceipts}>
      <ItemManager storeId={owner.store.id} items={(data as StoreItem[] | null) ?? []} />
    </PosFrame>
  );
}
