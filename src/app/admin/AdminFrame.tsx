import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandLogo } from "@/components/BrandLogo";
import { logoutAdmin } from "./login/actions";
import { LiveRefresh } from "./LiveRefresh";

export type AdminTab = "home" | "stock" | "shipments" | "settlement" | "reports";

const TABS: { key: AdminTab; href: string; label: string }[] = [
  { key: "home", href: "/admin", label: "ภาพรวม" },
  { key: "stock", href: "/admin/stock", label: "B2 สต๊อกฝากขาย" },
  { key: "shipments", href: "/admin/shipments", label: "B3 รอบส่งของ" },
  { key: "settlement", href: "/admin/settlement", label: "B4 ปิดยอด · รับเงิน" },
  { key: "reports", href: "/admin/reports", label: "รายงานร้าน" },
];

const ROLE_TH: Record<string, string> = {
  admin: "ผู้ดูแลระบบ", accounting: "ฝ่ายบัญชี", executive: "ผู้บริหาร", purchasing: "จัดซื้อ",
};

export type Overview = {
  as_of: string;
  stores: {
    id: string; code: string; name: string; stock_units: number; stock_wholesale_value: number; low_count: number;
    active_round: { id: string; round_no: number; status: string; received_at: string | null } | null; balance: number;
  }[];
  shipments: {
    id: string; shipment_type: string; status: string; delivered_at: string | null; received_by_owner_at: string | null;
    wholesale_value_total: number; reason: string | null; store_code: string; store_name: string; round_no: number;
    units_shipped: number; units_received: number; units_rejected: number;
  }[];
  rounds: {
    id: string; status: string; received_at: string | null; closed_at: string | null; paid_at: string | null; round_no: number;
    store_code: string; store_name: string; retail_total: number | null; wholesale_total: number | null;
    verification_status: string | null; period_start: string | null; period_end: string | null;
    due: number; paid: number; balance: number;
  }[];
  payments: {
    id: string; amount: number; method: string; status: string; paid_at: string; approved_at: string | null;
    reason: string | null; round_store_id: string; store_code: string; store_name: string; round_no: number;
  }[];
};

// โหลดผู้ใช้ + ภาพรวม (RLS ของผู้เรียก) สำหรับทุกหน้าหลังบ้าน
export async function loadAdmin() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) redirect("/admin/login");
  const { data: me } = await supabase.from("app_user").select("id, full_name, role").eq("auth_user_id", auth.claims.sub).single();
  if (!me || !(me.role in ROLE_TH)) redirect("/admin/login");
  const { data, error } = await supabase.rpc("admin_overview");
  if (error) throw new Error(error.message);
  return { supabase, me: me as { id: string; full_name: string; role: string }, overview: data as Overview };
}

export function AdminFrame({
  me, active, children,
}: {
  me: { full_name: string; role: string };
  active: AdminTab;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-4">
      <LiveRefresh />
      <header className="flex flex-wrap items-center gap-3">
        <BrandLogo className="h-10" />
        <h1 className="text-xl font-bold text-brand-dark">หลังบ้าน PROJECT ONE</h1>
        <span className="ml-auto text-sm text-zinc-600">{me.full_name} · {ROLE_TH[me.role]}</span>
        <form action={logoutAdmin}><button className="min-h-10 px-2 text-sm text-zinc-600 underline">ออกจากระบบ</button></form>
      </header>
      <nav className="flex flex-wrap gap-2" aria-label="เมนูหลังบ้าน">
        {TABS.map((t) => (
          <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}
            className={`flex min-h-12 items-center rounded-lg px-4 font-semibold ${active === t.key ? "bg-brand text-white" : "bg-brand-soft text-brand-dark"}`}>
            {t.label}
          </Link>
        ))}
        <span className="flex min-h-12 items-center rounded-lg border border-dashed border-brand-line px-4 text-zinc-500">
          B5 ผลประโยชน์ส่งเสริม · เฟสถัดไป
        </span>
      </nav>
      {children}
    </main>
  );
}
