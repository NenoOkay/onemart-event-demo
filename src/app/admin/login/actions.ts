"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { staffEmail } from "@/lib/auth/demo-pin";
import { ADMIN_ACCOUNTS } from "./accounts";

const ALLOWED_ROLES = ["admin", "accounting", "executive", "purchasing"];

const Input = z.object({
  account: z.enum(ADMIN_ACCOUNTS.map((a) => a.key) as [string, ...string[]]),
  password: z.string().min(6).max(100),
});

export type AdminLoginResult = { error: string } | undefined;

export async function loginAdmin(account: string, password: string): Promise<AdminLoginResult> {
  const parsed = Input.safeParse({ account, password });
  if (!parsed.success) return { error: "กรุณาเลือกบัญชีและใส่รหัสผ่าน" };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: staffEmail(parsed.data.account),
    password: parsed.data.password,
  });
  if (error || !data.user) return { error: "รหัสผ่านไม่ถูกต้อง" };

  const { data: me } = await supabase.from("app_user").select("role").eq("auth_user_id", data.user.id).single();
  if (!me || !ALLOWED_ROLES.includes(me.role)) {
    await supabase.auth.signOut();
    return { error: "บัญชีนี้ใช้หลังบ้านไม่ได้" };
  }
  redirect("/admin");
}

export async function logoutAdmin(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}
