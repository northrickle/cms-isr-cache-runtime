import { timingSafeEqual } from "node:crypto";

export function matchesSecret(value: string | null, expected: string): boolean {
  if (!value || !/^[a-f\d]{64}$/.test(value) || !/^[a-f\d]{64}$/.test(expected)) return false;
  return timingSafeEqual(Buffer.from(value, "hex"), Buffer.from(expected, "hex"));
}
