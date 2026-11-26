import { Suspense } from "react";
import { connection } from "next/server";
import type { StockRow } from "@/lib/pos/stock";
import { loadPosPage, PosFrame } from "../../PosFrame";
import { CountScreen } from "./CountScreen";

// POS · นับสต๊อก (เจ้าของร้านนับและยืนยัน) — ส่วนต่างต้องมีเหตุผลเสมอ (S-05)
export default function CountPage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { supabase, owner, pendingReceipts } = await loadPosPage();
  const { data, error } = await supabase.rpc("store_stock", { p_store_id: owner.store.id });
  if (error) throw new Error(error.message);
  const rows = ((data as StockRow[] | null) ?? []).slice().sort((a, b) => a.sku_code.localeCompare(b.sku_code));
  return (
    <PosFrame owner={owner} active="stock" pendingReceipts={pendingReceipts}>
      <CountScreen storeId={owner.store.id} rows={rows} />
    </PosFrame>
  );
}
