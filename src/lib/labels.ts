// ป้ายภาษาไทยของสถานะ (DD ชีต Enums) และตัวจัดรูปแบบเงิน — ใช้ร่วมกัน POS / หลังบ้าน

export const ROUND_STORE_STATUS: Record<string, string> = {
  selecting: "เลือกสินค้า",
  ordered: "สั่งแล้ว",
  shipped: "กำลังส่ง",
  received: "รับของแล้ว · กำลังขาย",
  counting: "นับปิดรอบแล้ว",
  closed: "ปิดยอดแล้ว · รอนำส่งเงิน",
  paid: "นำส่งครบแล้ว",
};

export const SHIPMENT_STATUS: Record<string, string> = {
  planned: "วางแผน",
  delivered: "ส่งถึงร้าน · รอตรวจรับ",
  received: "รับครบ",
  partially_received: "รับบางส่วน",
  rejected: "ไม่รับ",
};

export const SHIPMENT_TYPE: Record<string, string> = {
  initial: "ชุดแรก",
  refill: "เติมสินค้า",
  return_to_p1: "คืน P1",
};

export const PAYMENT_STATUS: Record<string, string> = {
  submitted: "รอบัญชียืนยัน",
  confirmed: "ยืนยันแล้ว",
  rejected: "ไม่ผ่าน",
};

export const PAYMENT_METHOD: Record<string, string> = {
  promptpay: "PromptPay",
  transfer: "โอนเงิน",
  cash: "เงินสด",
};

export const VERIFICATION_STATUS: Record<string, string> = {
  pending: "รอตรวจ",
  verified: "ตรวจแล้ว",
  rejected: "ไม่ผ่าน",
};

const bahtFmt = new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const baht = (n: number | string | null | undefined) => bahtFmt.format(Number(n ?? 0));

const intFmt = new Intl.NumberFormat("th-TH");
export const num = (n: number | string | null | undefined) => intFmt.format(Number(n ?? 0));

const dateFmt = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
const dateTimeFmt = new Intl.DateTimeFormat("th-TH", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok",
});
export const dateTh = (d: string | null | undefined) => (d ? dateFmt.format(new Date(d)) : "—");
export const dateTimeTh = (d: string | null | undefined) => (d ? dateTimeFmt.format(new Date(d)) : "—");

export const POS_PAY_METHOD: Record<string, string> = {
  cash: "เงินสด",
  promptpay_demo: "PromptPay (ตัวอย่าง)",
  credit: "เงินเชื่อ",
};

export const CREDIT_ENTRY: Record<string, string> = {
  credit_sale: "ขายเชื่อ",
  repayment: "รับชำระ",
  reversal: "ยกเลิกบิลเชื่อ",
};

// วันที่ปัจจุบันตามเวลาไทย (YYYY-MM-DD) และเลื่อนวัน — ใช้กำหนดช่วงรายงาน
export function todayBkk(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}
export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function isYmd(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}
const dayFmt = new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const dayTh = (ymd: string) => dayFmt.format(new Date(`${ymd}T00:00:00Z`));
