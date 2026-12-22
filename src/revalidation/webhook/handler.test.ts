import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { signProof } from "../../edge/index.js";
import { createWebhookHandler } from "./handler.js";
import { createStoryblokTags, createTagsForCacheEntry } from "../../cache/tags.js";

const storyblokTags = createStoryblokTags("123");
const tagsForCacheEntry = createTagsForCacheEntry(storyblokTags, ["card.content_reference"]);
const state = {
  allowedIps: undefined as string | undefined,
  preview: false,
  invalidate: vi.fn(),
};
function webhook(request: Request) {
  return createWebhookHandler({
    spaceId: "123",
    preview: state.preview,
    webhookToken: "a".repeat(64),
    edgeSecret: "c".repeat(64),
    allowedIps: state.allowedIps,
  }, state.invalidate)(request);
}

const uuid = "11111111-1111-1111-1111-111111111111";
beforeEach(() => {
  state.allowedIps = "192.0.2.20,192.0.2.21";
  state.preview = false;
  state.invalidate.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function request(action = "published", overrides = {}, token = "a".repeat(64), ip?: string) {
  const req = new Request(`https://site.test/api/storyblok/revalidate?token=${token}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(ip ? { "x-nf-client-connection-ip": ip } : {}),
    },
    body: JSON.stringify({
      action,
      space_id: 123,
      story_uuid: uuid,
      full_slug: "offers/item",
      ...overrides,
    }),
  });
  const proof = await signProof(
    req,
    new Uint8Array(await req.clone().arrayBuffer()),
    "192.0.2.20",
    "c".repeat(64),
  );
  for (const [name, value] of Object.entries(proof)) req.headers.set(name, value);
  return req;
}
const invalidated = () => new Set<string>(state.invalidate.mock.calls.map(([tag]) => tag));

test("publishing expires the cached 404 and resolved or previously unresolved dependencies only", async () => {
  // Given
  const delivery = await request();
  // When
  const response = await webhook(delivery);
  // Then
  expect(response.status).toBe(200);
  const tags = invalidated();
  expect(tags).toContain(storyblokTags.path("offers/item"));
  expect(tags).toContain(storyblokTags.uuid(uuid));
  expect(tags).toContain(storyblokTags.spaceChange);
  expect(tags).toContain(storyblokTags.overflow);
  expect(tags).not.toContain(storyblokTags.all);
  expect(tags).not.toContain(storyblokTags.branch("offers"));
  const unresolved = tagsForCacheEntry("home", {
    component: "card",
    content_reference: uuid,
  });
  expect(unresolved.some((tag) => tags.has(tag))).toBe(true);
  expect(tagsForCacheEntry("unrelated").some((tag) => tags.has(tag))).toBe(false);
  for (const [, profile] of state.invalidate.mock.calls) {
    expect(profile).toEqual({ expire: 0 });
  }
});

test.each(["unpublished", "deleted", "moved"])(
  "%s expires only the affected branches and their users",
  async (action) => {
    // Given
    const delivery = await request(action, {
      full_slug: "new/offers",
      old_full_slug: "old/offers",
      story_uuid: uuid,
    });
    // When
    const response = await webhook(delivery);
    // Then
    expect(response.status).toBe(200);
    const tags = invalidated();
    expect(tags).toContain(storyblokTags.branch("new/offers"));
    if (action === "moved") expect(tags).toContain(storyblokTags.branch("old/offers"));
    expect(tags).toContain(storyblokTags.uuid(uuid));
    expect(tags).not.toContain(storyblokTags.branch("new"));
    expect(tags).not.toContain(storyblokTags.all);
  },
);

test("repeated deliveries with a numeric story_id do not trigger global invalidation", async () => {
  // Given
  const firstDelivery = await request("published", { story_id: 42 });
  const secondDelivery = await request("published", { story_id: 42 });
  // When
  const first = await webhook(firstDelivery);
  const second = await webhook(secondDelivery);
  // Then
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  expect(invalidated()).not.toContain(storyblokTags.all);
});

test("reports partial failure without leaking the upstream error or the token", async () => {
  // Given
  state.invalidate.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error("private cache error"); });
  const delivery = await request();
  // When
  const response = await webhook(delivery);
  // Then
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain("private");
  expect(invalidated()).toContain(storyblokTags.uuid(uuid));
  expect(console.error).toHaveBeenCalledWith("[Storyblok webhook] failed", {
    status: 500,
    result: "Operation failed",
  });
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private");
});

test.each([undefined, "192.0.2.22", "192.0.2.20", "192.0.2.20, 192.0.2.22"])(
  "authenticates by token regardless of the platform IP header: %s",
  async (ip) => {
    // Given
    const unauthorized = await request("published", {}, "wrong", ip);
    // When
    const response = await webhook(unauthorized);
    // Then
    expect(response.status).toBe(401);
    expect(state.invalidate).not.toHaveBeenCalled();
    expect((await webhook(await request("published", {}, "a".repeat(64), ip))).status).toBe(200);
    expect(invalidated()).toContain(storyblokTags.spaceChange);
  },
);

test("authentication and payload rejection never touch cache", async () => {
  // Given
  const cases = [
    [await request("published", {}, "wrong"), 401],
    [await request("published", { space_id: 999 }), 403],
    [await request("published", {
      story_uuid: undefined,
      story_id: 42,
    }), 400],
    [await request("published", { story_uuid: "invalid" }), 400],
    [await request("moved"), 400],
    [await request("published", { full_slug: "../path" }), 400],
  ] as const;
  // When
  // Then
  for (const [req, status] of cases) expect((await webhook(req)).status).toBe(status);
  expect(state.invalidate).not.toHaveBeenCalled();
});

test("rejects duplicated URL tokens and oversized bodies", async () => {
  // Given
  const req = await request();
  const duplicate = new Request(`${req.url}&token=${"a".repeat(64)}`, req);
  // When
  // Then
  expect((await webhook(duplicate)).status).toBe(401);
  expect(
    (
      await webhook(
        new Request(await request(), { body: JSON.stringify({ text: "x".repeat(65536) }) }),
      )
    ).status,
  ).toBe(413);
  expect(state.invalidate).not.toHaveBeenCalled();
});

test("authenticated unrelated events are ignored", async () => {
  // Given
  const delivery = await request("asset.created");
  // When
  const response = await webhook(delivery);
  // Then
  expect(response.status).toBe(200);
  expect(state.invalidate).not.toHaveBeenCalled();
});

test("preview rejects the webhook even with valid credentials", async () => {
  // Given
  state.preview = true;
  // When
  // Then
  expect((await webhook(await request())).status).toBe(403);
  expect(state.invalidate).not.toHaveBeenCalled();
});

test("a correct token without Edge proof cannot invalidate cache", async () => {
  // Given
  const req = await request();
  req.headers.delete("x-storyblok-edge-signature");
  // When
  // Then
  expect((await webhook(req)).status).toBe(403);
  expect(state.invalidate).not.toHaveBeenCalled();
});

test.each([undefined, "", "192.0.2.20,invalid", "192.0.2.10"])(
  "rejects a valid proof when its IP is not allowed by configuration: %s",
  async (allowedIps) => {
    // Given
    const req = await request();
    state.allowedIps = allowedIps;
    // When
    // Then
    expect((await webhook(req)).status).toBe(403);
    expect(state.invalidate).not.toHaveBeenCalled();
  },
);
