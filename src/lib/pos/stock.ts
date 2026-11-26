// แถวสต๊อกจาก RPC store_stock (P6 / B2)
export type StockRow = {
  sku_id: string;
  sku_code: string;
  name: string;
  size_desc: string;
  base_uom: string;
  units_per_pack: number;
  on_hand: number;
  sold_7d: number;
  sold_since_receipt: number;
  last_receipt_at: string | null;
  unit_wholesale: number | null;
  low: boolean;
};

export const COUNT_REASONS = [
  { value: "damaged", label: "เสียหาย", note: "ร้านรับผิดชอบตามราคาส่ง" },
  { value: "lost", label: "สูญหาย", note: "ร้านรับผิดชอบตามราคาส่ง" },
  { value: "expired", label: "หมดอายุ", note: "ผู้รับผิดชอบรอมติ (N-01)" },
  { value: "miscount", label: "นับผิด/ปรับยอด", note: "ไม่ตั้งหนี้" },
] as const;
