// สรุปยอดประจำวัน (พิมพ์ 58 mm) — ฟังก์ชันล้วน
import type { ReceiptDoc, ReceiptLine } from "./PrinterAdapter";
import { baht, formatThaiDateTime, RECEIPT_WIDTH } from "./receipt";

export type DayCloseSlip = {
  storeName: string;
  businessDate: string; // YYYY-MM-DD
  closedAt: string; // ISO
  bills: number;
  sales: number;
  cashSales: number;
  promptpaySales: number;
  creditSales: number;
  creditRepaidCash: number;
  voidCount: number;
  voidAmount: number;
  ownSales: number;
  p1Wholesale: number;
  openingCash: number;
  expectedCash: number;
  countedCash: number;
  note: string | null;
};

export function buildDayCloseSlip(s: DayCloseSlip): ReceiptDoc {
  const [y, m, d] = s.businessDate.split("-").map(Number);
  const diff = Math.round((s.countedCash - s.expectedCash) * 100) / 100;
  const lines: ReceiptLine[] = [
    { kind: "text", text: "สรุปยอดประจำวัน (สาธิต)", align: "center", bold: true, size: "large" },
    { kind: "text", text: "ข้อมูลจำลองเพื่อการสาธิต", align: "center" },
    { kind: "text", text: s.storeName, align: "center", bold: true },
    { kind: "row", left: "วันที่", right: `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y + 543}` },
    { kind: "row", left: "ปิดยอดเมื่อ", right: formatThaiDateTime(s.closedAt) },
    { kind: "divider" },
    { kind: "row", left: `ยอดขาย ${s.bills} บิล`, right: baht(s.sales), bold: true },
    { kind: "row", left: "  เงินสด", right: baht(s.cashSales) },
    { kind: "row", left: "  PromptPay (สาธิต)", right: baht(s.promptpaySales) },
    { kind: "row", left: "  เงินเชื่อ", right: baht(s.creditSales) },
    { kind: "row", left: "  ของร้านเอง (รวมแล้ว)", right: baht(s.ownSales) },
  ];
  if (s.voidCount > 0) lines.push({ kind: "row", left: `ยกเลิก ${s.voidCount} บิล`, right: baht(s.voidAmount) });
  lines.push(
    { kind: "row", left: "รับชำระเชื่อ (เงินสด)", right: baht(s.creditRepaidCash) },
    { kind: "divider" },
    { kind: "row", left: "เงินทอนตั้งต้น", right: baht(s.openingCash) },
    { kind: "row", left: "เงินสดที่ควรมี", right: baht(s.expectedCash), bold: true },
    { kind: "row", left: "นับได้จริง", right: baht(s.countedCash), bold: true },
    { kind: "row", left: "ส่วนต่าง", right: diff === 0 ? "ตรง" : `${diff > 0 ? "+" : ""}${baht(diff)}` },
  );
  if (s.note) lines.push({ kind: "text", text: `หมายเหตุ: ${s.note}` });
  lines.push(
    { kind: "divider" },
    { kind: "row", left: "ของ P1 ที่ขาย (ราคาส่ง)", right: baht(s.p1Wholesale) },
    { kind: "text", text: "ยอดนำส่ง P1 คิดเมื่อปิดยอดรอบ", align: "center" },
    { kind: "feed", lines: 3 },
  );
  return { widthChars: RECEIPT_WIDTH, lines };
}
