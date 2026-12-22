import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAdminHandler } from "./admin.js";
import { createStoryblokTags } from "../cache/tags.js";

const storyblokTags = createStoryblokTags("123");
const state = {
  preview: false,
  invalidate: vi.fn(),
};
function revalidateAll(request: Request) {
  return createAdminHandler({
    spaceId: "123",
    preview: state.preview,
    adminToken: "b".repeat(64),
  }, state.invalidate)(request);
}

beforeEach(() => {
  state.preview = false;
  state.invalidate.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function admin(token = "b".repeat(64)) {
  return new Request("https://example.invalid/api/cache/revalidate-all", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
}
test("only the independent administrator credential expires all data", async () => {
  // Given
  const unauthorized = admin("a".repeat(64));
  // When
  const rejected = await revalidateAll(unauthorized);
  // Then
  expect(rejected.status).toBe(401);
  expect(state.invalidate).not.toHaveBeenCalled();
  const response = await revalidateAll(admin());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(state.invalidate.mock.calls).toEqual([[storyblokTags.all, { expire: 0 }], [storyblokTags.spaceChange, { expire: 0 }]]);
});

test("preview rejects administrative invalidation even with valid credentials", async () => {
  // Given
  state.preview = true;
  // When
  // Then
  expect((await revalidateAll(admin())).status).toBe(403);
  expect(state.invalidate).not.toHaveBeenCalled();
});
