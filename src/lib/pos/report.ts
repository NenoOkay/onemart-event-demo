import { addDays, todayBkk } from "@/lib/labels";

export const RANGES = [
  { key: "today", label: "วันนี้", days: 1 },
  { key: "7d", label: "7 วัน", days: 7 },
  { key: "30d", label: "30 วัน", days: 30 },
] as const;
export type RangeKey = (typeof RANGES)[number]["key"];

// ช่วงรายงานตามเวลาไทย: ถึงวันนี้ ย้อนหลัง n วัน
export function reportRange(raw: unknown): { key: RangeKey; from: string; to: string } {
  const r = RANGES.find((x) => x.key === raw) ?? RANGES[0];
  const to = todayBkk();
  return { key: r.key, from: addDays(to, 1 - r.days), to };
}
