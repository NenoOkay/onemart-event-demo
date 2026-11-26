import Link from "next/link";

export type PosTab = "sale" | "receive" | "stock" | "report" | "more";

const TABS: { key: PosTab; href: string; label: string }[] = [
  { key: "sale", href: "/pos", label: "ขาย" },
  { key: "receive", href: "/pos/receive", label: "รับของ" },
  { key: "stock", href: "/pos/stock", label: "สต๊อก" },
  { key: "report", href: "/pos/report", label: "รายงาน" },
  { key: "more", href: "/pos/more", label: "เมนู" },
];

// เมนูหลักของ POS (ปุ่มสูง ≥ 48 px · จอ 6 นิ้ว)
export function PosNav({ active, pendingReceipts = 0 }: { active: PosTab; pendingReceipts?: number }) {
  return (
    <nav className="grid grid-cols-5 border-b border-zinc-200 bg-white" aria-label="เมนู POS">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={`relative flex min-h-12 items-center justify-center text-[15px] font-semibold ${
            active === t.key ? "border-b-4 border-brand text-brand" : "text-zinc-600"
          }`}
        >
          {t.label}
          {t.key === "receive" && pendingReceipts > 0 && (
            <span className="ml-1 rounded-full bg-accent px-2 text-sm text-white" aria-label={`รอตรวจรับ ${pendingReceipts} รายการ`}>
              {pendingReceipts}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
