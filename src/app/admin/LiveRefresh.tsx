"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// หลังบ้าน Realtime: มีบิลใหม่ ส่งของ ตรวจรับ หรือแจ้งนำส่ง → โหลดข้อมูลหน้าใหม่ (ไม่ต้องกดรีเฟรช)
export function LiveRefresh() {
  const router = useRouter();
  const [supabase] = useState(createClient);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bump = () => { clearTimeout(timer); timer = setTimeout(() => router.refresh(), 400); };
    const ch = supabase.channel("admin-live");
    for (const table of ["pos_sale", "shipment", "store_payment", "stock_movement"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table }, bump);
    }
    ch.subscribe((s) => setLive(s === "SUBSCRIBED"));
    const poll = setInterval(() => router.refresh(), 120_000);
    return () => { clearTimeout(timer); clearInterval(poll); supabase.removeChannel(ch); };
  }, [supabase, router]);

  return (
    <span className={`fixed bottom-3 right-3 z-40 rounded-full px-3 py-1 text-xs font-semibold shadow ${live ? "bg-emerald-600 text-white" : "bg-zinc-300 text-zinc-700"}`}>
      {live ? "● สด" : "○ กำลังเชื่อมต่อ"}
    </span>
  );
}
