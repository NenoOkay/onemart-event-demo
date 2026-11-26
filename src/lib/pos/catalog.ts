import type { SupabaseClient } from "@supabase/supabase-js";
import type { BarcodeEntry, CatalogItem } from "./cart";

export type PosContext = {
  store: { id: string; code: string; name: string };
  ownerName: string;
  items: CatalogItem[];
  barcodes: BarcodeEntry[];
  bestSkuIds: string[]; // ปุ่มลัด 8 สินค้าขายดี 7 วัน
  pendingReceipts: number; // รายการส่งของที่รอตรวจรับ (ป้ายเมนู)
};

// โหลดข้อมูลหน้าขายของร้านเจ้าของบัญชีที่ login (RLS จำกัดให้เห็นเฉพาะร้านตน)
export async function loadPosContext(supabase: SupabaseClient, authUserId: string): Promise<PosContext | null> {
  const { data: me } = await supabase
    .from("app_user").select("id, full_name, role").eq("auth_user_id", authUserId).single();
  if (!me || me.role !== "store_owner") return null;

  const { data: store } = await supabase
    .from("store").select("id, code, name").eq("owner_user_id", me.id).single();
  if (!store) return null;

  const [skus, barcodes, prices, stock, best, pending, own] = await Promise.all([
    supabase.from("sku").select("id, sku_code, size_desc, base_uom, product:product_id (name_th)").eq("status", "active"),
    supabase.from("barcode").select("barcode, sku_id, units_per_level"),
    supabase.from("v_store_price_current").select("sku_id, retail_price_per_unit").eq("store_id", store.id),
    supabase.from("v_stock_on_hand").select("sku_id, qty_on_hand").eq("store_id", store.id),
    supabase.from("v_best_seller_7d").select("sku_id, qty_7d").eq("store_id", store.id).order("qty_7d", { ascending: false }).limit(8),
    supabase.from("shipment").select("id", { count: "exact", head: true }).eq("status", "delivered"),
    supabase.from("store_item").select("id, name, barcode, retail_price").eq("store_id", store.id).eq("status", "active").order("name"),
  ]);
  for (const r of [skus, barcodes, prices, stock, best, own]) if (r.error) throw new Error(r.error.message);

  const priceBySku = new Map(prices.data!.map((p) => [p.sku_id, Number(p.retail_price_per_unit)]));
  const stockBySku = new Map(stock.data!.map((s) => [s.sku_id, Number(s.qty_on_hand)]));

  // ขายได้เฉพาะสินค้าที่ร้านตั้งราคาแล้ว
  const items: CatalogItem[] = skus.data!
    .filter((s) => priceBySku.has(s.id))
    .map((s) => ({
      skuId: s.id,
      skuCode: s.sku_code,
      name: (s.product as unknown as { name_th: string } | null)?.name_th ?? s.sku_code,
      sizeDesc: s.size_desc,
      baseUom: s.base_uom,
      price: priceBySku.get(s.id)!,
      stock: stockBySku.get(s.id) ?? 0,
    }))
    .sort((a, b) => a.skuCode.localeCompare(b.skuCode));

  const sellable = new Set(items.map((i) => i.skuId));
  // ของร้านเอง (SD-03) ต่อท้ายรายการ — ค้นหา/สแกนได้ แต่ไม่อยู่ในปุ่มลัดขายดี (ขายดีนับเฉพาะของ P1)
  const ownItems: CatalogItem[] = own.data!.map((o) => ({
    skuId: `si:${o.id}`, skuCode: "ร้าน", name: o.name, sizeDesc: "", baseUom: "ชิ้น",
    price: Number(o.retail_price), stock: 0, owner: "store", storeItemId: o.id,
  }));
  const bestSkuIds = best.data!.map((b) => b.sku_id).filter((id) => sellable.has(id));
  for (const it of items) if (bestSkuIds.length < 8 && !bestSkuIds.includes(it.skuId)) bestSkuIds.push(it.skuId);

  return {
    store,
    ownerName: me.full_name,
    items: [...items, ...ownItems],
    // บาร์โค้ด P1 มาก่อน: ถ้าชนกันนับเป็นของ P1 (SD-03)
    barcodes: [
      ...barcodes.data!
        .filter((b) => sellable.has(b.sku_id))
        .map((b) => ({ barcode: b.barcode, skuId: b.sku_id, unitsPerLevel: b.units_per_level })),
      ...own.data!.filter((o) => o.barcode).map((o) => ({ barcode: o.barcode as string, skuId: `si:${o.id}`, unitsPerLevel: 1 })),
    ],
    bestSkuIds,
    pendingReceipts: pending.count ?? 0,
  };
}
