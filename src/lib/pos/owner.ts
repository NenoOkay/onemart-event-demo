import type { SupabaseClient } from "@supabase/supabase-js";

export type OwnerStore = { store: { id: string; code: string; name: string }; ownerName: string };

// ร้านของเจ้าของบัญชีที่ login (RLS จำกัดให้เห็นเฉพาะร้านตน) · ไม่ใช่เจ้าของร้าน = null
export async function loadOwnerStore(supabase: SupabaseClient, authUserId: string): Promise<OwnerStore | null> {
  const { data: me } = await supabase
    .from("app_user").select("id, full_name, role").eq("auth_user_id", authUserId).single();
  if (!me || me.role !== "store_owner") return null;
  const { data: store } = await supabase.from("store").select("id, code, name").eq("owner_user_id", me.id).single();
  if (!store) return null;
  return { store, ownerName: me.full_name };
}

// จำนวนรายการส่งของที่รอร้านตรวจรับ (ป้ายบนเมนู)
export async function countPendingReceipts(supabase: SupabaseClient): Promise<number> {
  const { count } = await supabase.from("shipment").select("id", { count: "exact", head: true }).eq("status", "delivered");
  return count ?? 0;
}
