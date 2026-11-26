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
