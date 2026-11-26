import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandLogo } from "@/components/BrandLogo";
import { countPendingReceipts, loadOwnerStore, type OwnerStore } from "@/lib/pos/owner";
import { logout } from "./login/actions";
import { PosNav, type PosTab } from "./PosNav";

// หัวจอ + เมนูของหน้า POS (ยกเว้นหน้าขายที่มีหัวจอของตัวเอง) · คืนร้านของผู้ใช้ให้หน้าใช้ต่อ
export async function loadPosPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/pos/login");
  const owner = await loadOwnerStore(supabase, data.claims.sub);
  if (!owner) redirect("/pos/login");
  const pendingReceipts = await countPendingReceipts(supabase);
  return { supabase, owner, pendingReceipts };
}

export function PosFrame({
  owner, active, pendingReceipts, children,
}: {
  owner: OwnerStore;
  active: PosTab;
  pendingReceipts: number;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-zinc-200 px-3 py-2">
        <BrandLogo className="h-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold">{owner.store.name}</div>
          <span className="rounded bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">POS · เฟสถัดไป</span>
        </div>
        <form action={logout}>
          <button className="min-h-12 px-3 text-sm text-zinc-600">ออกจากระบบ</button>
        </form>
      </header>
      <PosNav active={active} pendingReceipts={pendingReceipts} />
      {children}
    </main>
  );
}
