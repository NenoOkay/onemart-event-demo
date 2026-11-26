// เพิ่มบัญชีเจ้าหน้าที่เดโมที่ยังไม่มี (เช่น accounting ของ Sales Demo เฟส 1 · SD-07 ⑥) โดยไม่แตะ Ledger
// รัน: node scripts/seed/add-staff.ts   (ต้องมี SUPABASE_SECRET_KEY ใน .env.local)
// รันซ้ำได้ — ข้ามบัญชีที่มีอยู่แล้ว · รหัสผ่านต่อท้ายใน scripts/.demo-credentials.json (ไม่ขึ้น git)
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { staffEmail } from "../../src/lib/auth/demo-pin.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
process.loadEnvFile(here("../../.env.local"));
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const demo = JSON.parse(readFileSync(here("./demo-data.json"), "utf8"));
const CRED_FILE = here("../.demo-credentials.json");
const creds: { key: string; role: string; email: string; password: string }[] = JSON.parse(readFileSync(CRED_FILE, "utf8"));

const { data: admin, error: e0 } = await db.from("app_user").select("id").eq("role", "admin").order("created_at").limit(1).single();
if (e0 || !admin) throw new Error(`ไม่พบผู้ดูแล: ${e0?.message}`);

for (const s of demo.staff as { key: string; full_name: string; role: string }[]) {
  if (creds.some((c) => c.key === s.key)) continue;
  const email = staffEmail(s.key);
  const password = randomBytes(12).toString("base64url");
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`สร้าง ${email} ไม่ได้: ${error.message}`);
  const { error: e1 } = await db.from("app_user").insert({
    auth_user_id: data.user.id, full_name: s.full_name, role: s.role, created_by: admin.id,
  });
  if (e1) throw new Error(`app_user ${s.key}: ${e1.message}`);
  creds.push({ key: s.key, role: s.role, email, password });
  writeFileSync(CRED_FILE, JSON.stringify(creds, null, 2));
  console.log(`✓ เพิ่ม ${s.key} (${s.role})`);
}

const { data: rs } = await db.from("round_store").select("status, store:store_id (code)");
console.log(`รอบของร้าน: ${(rs ?? []).map((r) => `${(r.store as unknown as { code: string }).code}=${r.status}`).join(" ")}`);
