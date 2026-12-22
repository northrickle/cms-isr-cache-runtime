import { expect, test } from "vitest";
import { readBytes, parseWebhookBody } from "./webhook/body.js";
import { matchesSecret } from "./security.js";

const token = "a".repeat(64);
test("accepts only the complete matching secret", () => {
  // Given
  const supplied = token;
  // When
  const result = matchesSecret(supplied, token);
  // Then
  expect(result).toBe(true);
  for (const value of [null, "", "a".repeat(63), "b".repeat(64), "A".repeat(64), `${token}x`]) {
    expect(matchesSecret(value, token)).toBe(false);
  }
});

test.each([undefined, "1"])("bounds actual UTF-8 bytes with Content-Length %s", async (length) => {
  // Given
  const headers = length === undefined ? undefined : { "content-length": length };
  const request = new Request("https://site.test", {
    method: "POST",
    headers,
    body: JSON.stringify({ text: "ą".repeat(33_000) }),
  });

  // When
  const result = readBytes(request);

  // Then
  await expect(result).rejects.toMatchObject({ status: 413 });
});

test("rejects malformed JSON", () => {
  // Given
  const bytes = new TextEncoder().encode("not JSON");

  // When
  const parse = () => parseWebhookBody(bytes);

  // Then
  expect(parse).toThrow(expect.objectContaining({ status: 400 }));
});
