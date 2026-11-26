import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { ReceiptSale } from "@/lib/printing/receipt";
import { ReceiptView } from "./ReceiptView";

// P4 ใบเสร็จ — อ่านจากบิลที่บันทึกแล้วในฐานข้อมูล (RLS: เห็นเฉพาะบิลร้านตน)
export default function ReceiptPage(props: PageProps<"/pos/receipt/[id]">) {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลดใบเสร็จ…</p>}>
      <ReceiptLoader {...props} />
    </Suspense>
  );
}

type LineRow = {
  owner: string;
  item_name: string | null;
  qty_units: number;
  retail_price_per_unit: number;
  line_total: number;
  sku: { size_desc: string; product: { name_th: string } | null } | null;
};

async function ReceiptLoader({ params, searchParams }: PageProps<"/pos/receipt/[id]">) {
  await connection();
  const { id } = await params;
  const autoPrint = (await searchParams).new === "1";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/pos/login");

  const { data: sale } = await supabase
    .from("pos_sale")
    .select(`external_txn_id, sold_at, payment_method, total_amount, cash_received, change_amount,
             store:store_id (name),
             lines:pos_sale_line (owner, item_name, qty_units, retail_price_per_unit, line_total, sku:sku_id (size_desc, product:product_id (name_th)))`)
    .eq("id", id)
    .single();
  if (!sale) notFound();

  // บิลยกเลิก + ลูกค้าเชื่อ (ชื่อลูกค้าเห็นเฉพาะเจ้าของร้าน — RLS)
  const [{ data: voids }, { data: credit }] = await Promise.all([
    supabase.from("pos_sale").select("created_at, reason").eq("reverses_id", id).limit(1),
    sale.payment_method === "credit"
      ? supabase.from("customer_credit_entry").select("due_date, customer:customer_id (nickname)")
          .eq("pos_sale_id", id).eq("entry_type", "credit_sale").maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const voided = voids?.[0] ? { at: voids[0].created_at as string, reason: (voids[0].reason as string) ?? "" } : null;

  const receipt: ReceiptSale = {
    storeName: (sale.store as unknown as { name: string } | null)?.name ?? "",
    billNo: sale.external_txn_id,
    soldAt: sale.sold_at,
    paymentMethod: sale.payment_method,
    total: Number(sale.total_amount),
    cashReceived: sale.cash_received === null ? null : Number(sale.cash_received),
    change: sale.change_amount === null ? null : Number(sale.change_amount),
    credit: sale.payment_method === "credit"
      ? {
          customer: (credit as { customer: { nickname: string } | null } | null)?.customer?.nickname ?? null,
          dueDate: (credit as { due_date: string | null } | null)?.due_date ?? null,
        }
      : null,
    voided,
    lines: (sale.lines as unknown as LineRow[]).map((l) => ({
      name: l.owner === "store" ? l.item_name ?? "สินค้าของร้าน" : l.sku?.product?.name_th ?? "",
      sizeDesc: l.sku?.size_desc ?? "",
      own: l.owner === "store",
      qty: l.qty_units,
      unitPrice: Number(l.retail_price_per_unit),
      lineTotal: Number(l.line_total),
    })),
  };
  return <ReceiptView receipt={receipt} autoPrint={autoPrint} />;
}
