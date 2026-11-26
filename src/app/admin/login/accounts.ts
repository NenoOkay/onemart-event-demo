// บัญชีเจ้าหน้าที่เดโมที่เข้าหลังบ้านได้ (รหัสผ่านอยู่ใน scripts/.demo-credentials.json)
export const ADMIN_ACCOUNTS = [
  { key: "admin", label: "ผู้ดูแลระบบ / P1", note: "ส่งของ · ปิดยอด" },
  { key: "accounting", label: "ฝ่ายบัญชี", note: "ปิดยอด · ยืนยันรับเงิน" },
  { key: "executive", label: "ผู้บริหาร", note: "ดูอย่างเดียว" },
] as const;
