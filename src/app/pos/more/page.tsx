import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadPosPage, PosFrame } from "../PosFrame";

const MENU: { href: string; title: string; desc: string }[] = [
  { href: "/pos/day-close", title: "ปิดยอดประจำวัน", desc: "นับเงินสดในลิ้นชัก เทียบกับยอดขาย แล้วพิมพ์สรุปยอด" },
  { href: "/pos/bills", title: "บิลขาย · ยกเลิกบิล", desc: "ดูบิลย้อนหลัง พิมพ์ซ้ำ หรือยกเลิกบิล (ต้องระบุเหตุผล)" },
  { href: "/pos/credit", title: "ลูกค้าเงินเชื่อ", desc: "ยอดค้างรายคน รับชำระทีละส่วน ดูค้างเกินกำหนด" },
  { href: "/pos/prices", title: "ราคาขายของร้าน (P5)", desc: "ร้านตั้งราคาเอง เทียบราคาแนะนำ ร้านสะดวกซื้อ และราคาส่ง" },
  { href: "/pos/items", title: "สินค้าของร้านเอง", desc: "ของที่ร้านหามาเอง (ไม่ใช่ของ P1) ลงทะเบียนราคา/บาร์โค้ด" },
  { href: "/pos/settle", title: "นำส่งเงินให้ P1", desc: "ยอดที่ต้องนำส่งตามราคาส่งของที่ขายได้ และแจ้งโอน" },
];

// เมนูเพิ่มเติมของ POS (จอ 6 นิ้ว — แถบเมนูหลักมีได้ 5 ช่อง)
export default function MorePage() {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">กำลังโหลด…</p>}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  const { owner, pendingReceipts } = await loadPosPage();
  return (
    <PosFrame owner={owner} active="more" pendingReceipts={pendingReceipts}>
      <ul className="flex flex-col gap-2 p-3">
        {MENU.map((m) => (
          <li key={m.href}>
            <Link href={m.href} className="flex min-h-16 flex-col justify-center rounded-xl border border-zinc-200 px-4 py-2 active:bg-zinc-100">
              <span className="text-lg font-semibold text-brand-dark">{m.title}</span>
              <span className="text-sm text-zinc-600">{m.desc}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PosFrame>
  );
}
