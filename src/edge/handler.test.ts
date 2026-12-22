import { expect, test, vi } from "vitest";
import { handleEdgeRequest } from "./handler.js";
import { verifyProof } from "./proof.js";

const secret = "c".repeat(64);
function setup(ip: string, allowedIps: string | undefined = "192.0.2.20,192.0.2.21") {
  const next = vi.fn(async (request?: Request) => {
    void request;
    return new Response("ok");
  });
  return {
    next,
    handler: (request: Request) => handleEdgeRequest(request, {
      ip,
      next,
    }, {
      preview: false,
      edgeSecret: secret,
      allowedIps,
      adminPath: "/api/cache/revalidate-all",
    }),
  };
}
test.each(["192.0.2.20", "192.0.2.21"])(
  "Edge signs allowed IP %s and preserves body",
  async (ip) => {
    // Given
    const { next, handler } = setup(ip);
    const req = new Request("https://site.test/api/storyblok/revalidate?token=abc", {
      method: "POST",
      headers: { "x-storyblok-edge-signature": "forged" },
      body: '{"action":"published"}',
    });
    // When
    const response = await handler(req);
    // Then
    expect(response.status).toBe(200);
    const forwarded = next.mock.calls[0][0]!;
    const bytes = new Uint8Array(await forwarded.clone().arrayBuffer());
    expect(await verifyProof(forwarded, bytes, secret, ["192.0.2.20", "192.0.2.21"])).toBe(
      true,
    );
    expect(new TextDecoder().decode(bytes)).toBe('{"action":"published"}');
  },
);
test.each(["", "127.0.0.1", "192.0.2.1"])(
  "Edge rejects IP %s despite forged headers",
  async (ip) => {
    // Given
    const { next, handler } = setup(ip);
    const req = new Request("https://site.test/api/storyblok/revalidate", {
      method: "POST",
      headers: {
        "x-forwarded-for": "192.0.2.20",
        "x-nf-client-connection-ip": "192.0.2.20",
      },
    });
    // When
    const response = await handler(req);
    // Then
    expect(response.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  },
);
test("administrative endpoint passes through from arbitrary IP without proof", async () => {
  // Given
  const { next, handler } = setup("192.0.2.1");
  const req = new Request("https://site.test/api/cache/revalidate-all", { method: "POST" });
  // When
  const response = await handler(req);
  // Then
  expect(response.status).toBe(200);
  expect(next).toHaveBeenCalledOnce();
});

test.each(["", "192.0.2.20,invalid"])(
  "invalid IP configuration blocks the webhook: %s",
  async (allowedIps) => {
    // Given
    const { next, handler } = setup("192.0.2.20", allowedIps);
    const req = new Request("https://site.test/api/storyblok/revalidate", {
      method: "POST",
      body: "{}",
    });
    // When
    const response = await handler(req);
    // Then
    expect(response.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  },
);

test("Edge signs requests for addresses on the configured allowlist", async () => {
  // Given
  const { next, handler } = setup("192.0.2.10", "192.0.2.10");
  const req = new Request("https://site.test/api/storyblok/revalidate", {
    method: "POST",
    body: "{}",
  });
  // When
  const response = await handler(req);
  // Then
  expect(response.status).toBe(200);
  const forwarded = next.mock.calls[0][0]!;
  const bytes = new Uint8Array(await forwarded.clone().arrayBuffer());
  expect(await verifyProof(forwarded, bytes, secret, ["192.0.2.10"])).toBe(true);
  expect(await verifyProof(forwarded, bytes, secret, ["192.0.2.20"])).toBe(false);
});
