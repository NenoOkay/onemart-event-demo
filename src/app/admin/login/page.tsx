"use client";

import { useState, useTransition } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { loginAdmin } from "./actions";
import { ADMIN_ACCOUNTS } from "./accounts";

export default function AdminLoginPage() {
  const [account, setAccount] = useState<string>("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await loginAdmin(account, password);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
        <BrandLogo className="h-16 self-start" />
        <h1 className="text-2xl font-bold text-brand-dark">เข้าสู่ระบบหลังบ้าน</h1>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm text-zinc-500">บัญชีเจ้าหน้าที่ (เดโม)</legend>
          {ADMIN_ACCOUNTS.map((a) => (
            <label key={a.key}
              className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-3 ring-1 ${account === a.key ? "bg-brand-soft ring-brand" : "ring-zinc-300"}`}>
              <input type="radio" name="account" value={a.key} checked={account === a.key}
                onChange={() => { setAccount(a.key); setError(null); }} />
              <span className="font-semibold">{a.label}</span>
              <span className="text-sm text-zinc-500">{a.note}</span>
            </label>
          ))}
        </fieldset>
        <input type="password" value={password} placeholder="รหัสผ่าน"
          onChange={(e) => { setPassword(e.target.value); setError(null); }}
          className="min-h-12 rounded-lg px-4 text-lg ring-1 ring-zinc-300 focus:ring-2 focus:ring-brand" />
        <p className="min-h-6 text-red-600" role="alert">{error}</p>
        <button disabled={pending || !password} className="min-h-12 rounded-lg bg-brand text-lg font-bold text-white disabled:opacity-50">
          {pending ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
        </button>
      </form>
    </main>
  );
}
