import { expect, test } from "vitest";
import { readBytes } from "../revalidation/webhook/body.js";
import { signProof, verifyProof } from "./proof.js";
const allowedIps = ["192.0.2.20", "192.0.2.21"];
const secret = "c".repeat(64);
test.each(["192.0.2.20", "192.0.2.21"])(
  "proof authenticates %s and binds request content",
  async (ip) => {
    // Given
    const req = new Request("https://example.invalid/api/storyblok/revalidate?token=abc", {
      method: "POST",
      body: "{}",
    });
    const bytes = new TextEncoder().encode("{}");
    const proof = await signProof(req, bytes, ip, secret);
    Object.entries(proof).forEach(([k, v]) => req.headers.set(k, v));
    // When
    const result = await verifyProof(req, bytes, secret, allowedIps);
    // Then
    expect(result).toBe(true);
    expect(await verifyProof(req, new TextEncoder().encode("[]"), secret, allowedIps)).toBe(false);
    expect(await verifyProof(req, bytes, "d".repeat(64), allowedIps)).toBe(false);
    expect(
      await verifyProof(new Request(req.url + "&extra=1", req), bytes, secret, allowedIps),
    ).toBe(false);
    req.headers.set("x-storyblok-edge-timestamp", "1");
    expect(await verifyProof(req, bytes, secret, allowedIps)).toBe(false);
  },
);
test("missing proof is rejected and bodies are bounded", async () => {
  // Given
  const req = new Request("https://example.invalid", {
    method: "POST",
    body: "x".repeat(65537),
  });
  // When
  const result = await verifyProof(req, new Uint8Array(), secret, allowedIps);
  // Then
  expect(result).toBe(false);
  await expect(readBytes(req)).rejects.toThrow();
});

test("expired and future authentic proofs are rejected", async () => {
  // Given
  const req = new Request("https://example.invalid/api/storyblok/revalidate", { method: "POST" });
  const bytes = new Uint8Array();
  const now = Date.now();
  const { vi } = await import("vitest");
  // When
  // Then
  try {
    vi.useFakeTimers();
    for (const offset of [-61000, 6000]) {
      vi.setSystemTime(now + offset);
      const proof = await signProof(req, bytes, "192.0.2.20", secret);
      Object.entries(proof).forEach(([k, v]) => req.headers.set(k, v));
      vi.setSystemTime(now);
      expect(await verifyProof(req, bytes, secret, allowedIps)).toBe(false);
    }
  } finally {
    vi.useRealTimers();
  }
});
