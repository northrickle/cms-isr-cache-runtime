import { afterEach, expect, test, vi } from "vitest";
import { resolveSitemap } from "next/dist/build/webpack/loaders/metadata/resolve-route-data.js";
import { cacheLife, cacheTag } from "next/cache.js";
import { createStoryblokTags } from "./cache/index.js";
import { createStoryblokRuntime } from "./index.js";

vi.mock("server-only", () => ({}));
vi.mock("next/cache.js", () => ({
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
  revalidateTag: vi.fn(),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test("tags settings before returning their content and rejects the wrong component", async () => {
  // Given
  const tags = createStoryblokTags(123);
  const uuid = "00000000-0000-0000-0000-000000000042";
  const content = {
    component: "settings",
    label: "Menu",
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const slug = new URL((input as Request).url).pathname.split("/").at(-1);
    if (slug === "missing") return Response.json({}, { status: 404 });
    return Response.json({
      story: {
        id: 42,
        uuid,
        full_slug: slug,
        content: slug === "page" ? { component: "page" } : content,
      },
      cv: 1,
      links: [],
      rels: [],
    });
  });
  const readCachedSiteSettings = vi.fn(
    async (
      slug: string,
      language?: string,
    ): Promise<{ component: string } | null> => {
      return runtime.readSiteSettingsForCache(slug, language);
    },
  );
  const runtime = createStoryblokRuntime({
    spaceId: 123,
    accessToken: "test",
    region: "eu",
    preview: false,
    siteSettingsComponent: "settings",
    readCachedStory: async () => null,
    readCachedSiteSettings,
  });

  // When
  const settings = await runtime.getPublishedSiteSettings("/menu/", "pl");
  const settingsTagCalls = vi.mocked(cacheTag).mock.calls.slice();
  const settingsAsStory = await runtime.readStoryForCache("menu");
  const missingSettings = await runtime.readSiteSettingsForCache("missing");
  const pageAsSettings = runtime.readSiteSettingsForCache("page");

  // Then
  await expect(pageAsSettings).rejects.toThrow("content type");
  expect(readCachedSiteSettings).toHaveBeenCalledExactlyOnceWith("menu", "pl");
  expect(settings).toEqual(content);
  expect(settingsTagCalls).toEqual([[
    tags.all,
    tags.path("menu"),
    tags.branch("menu"),
    tags.uuid(uuid),
  ]]);
  expect(settingsAsStory).toBeNull();
  expect(missingSettings).toBeNull();
});

test("returns the complete published story for the normalized slug and requested language", async () => {
  // Given
  const tags = createStoryblokTags(123);
  const story = {
    id: 42,
    uuid: "00000000-0000-0000-0000-000000000042",
    full_slug: "offers/item",
    content: {
      component: "page",
      title: "Oferta",
    },
  };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      story,
      cv: 1,
      links: [],
      rels: [],
    }),
  );
  const readCachedStory = vi.fn(
    async (
      slug: string,
      language?: string,
    ): Promise<typeof story | null> => {
      return runtime.readStoryForCache(slug, language);
    },
  );
  const runtime = createStoryblokRuntime({
    spaceId: 123,
    accessToken: "test",
    region: "eu",
    preview: false,
    siteSettingsComponent: "settings",
    readCachedStory,
    readCachedSiteSettings: async () => null,
  });

  // When
  const result = await runtime.getPublishedStory(["offers", "item"], "pl");

  // Then
  expect(readCachedStory).toHaveBeenCalledExactlyOnceWith("offers/item", "pl");
  expect(result).toEqual(story);
  expect(cacheTag).toHaveBeenCalledExactlyOnceWith(
    tags.all,
    tags.path("offers/item"),
    tags.branch("offers"),
    tags.branch("offers/item"),
    tags.uuid(story.uuid),
  );
});

test("serves fresh drafts by ID and slug without invoking the persistent cache", async () => {
  // Given
  const linkedUuid = "00000000-0000-0000-0000-000000000043";
  let title = "Before";
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL((input as Request).url);
    if (url.searchParams.has("by_uuids")) {
      return Response.json({
        stories: [{ id: 43, uuid: linkedUuid, full_slug: "oferta", content: { component: "page" } }],
        cv: 1,
      });
    }
    const slug = decodeURIComponent(url.pathname.split("/").at(-1)!);
    if (slug === "missing") return Response.json({}, { status: 404 });
    const settings = slug === "menu";
    const content = settings
      ? { component: "settings", title }
      : { component: "page", title, link: { fieldtype: "multilink", linktype: "story", id: linkedUuid } };
    return Response.json({ story: { id: 42, full_slug: slug, content }, link_uuids: settings ? [] : [linkedUuid], cv: 1 });
  });
  const readCachedStory = vi.fn(async () => null);
  const readCachedSiteSettings = vi.fn(async () => null);
  const runtime = createStoryblokRuntime({
    spaceId: 123,
    accessToken: "test",
    region: "eu",
    preview: true,
    siteSettingsComponent: "settings",
    readCachedStory,
    readCachedSiteSettings,
  });

  // When
  const before = await runtime.getDraftStory(42, "pl");
  title = "After";
  const after = await runtime.getDraftStory(42, "pl");
  const settings = await runtime.getDraftSiteSettings("/menu/", "pl");
  const missing = await runtime.getDraftStory("missing", "pl");
  const settingsAsStory = await runtime.getDraftStory("menu", "pl");
  const [pageAsSettings, invalidId] = await Promise.allSettled([
    runtime.getDraftSiteSettings("page", "pl"),
    runtime.getDraftStory(Number.MAX_SAFE_INTEGER + 1),
  ]);

  // Then
  expect(before?.content).toMatchObject({ title: "Before", link: { story: { full_slug: "oferta" } } });
  expect(after?.content).toMatchObject({ title: "After" });
  expect(settings).toMatchObject({ title: "After", component: "settings" });
  expect(missing).toBeNull();
  expect(settingsAsStory).toBeNull();
  expect(pageAsSettings).toMatchObject({
    status: "rejected",
    reason: { message: expect.stringContaining("content type") },
  });
  expect(invalidId).toMatchObject({
    status: "rejected",
    reason: { message: expect.stringContaining("safe integer") },
  });
  for (const [input] of request.mock.calls) {
    const httpRequest = input as Request;
    const url = new URL(httpRequest.url);
    expect(httpRequest.cache).toBe("no-store");
    expect(url.searchParams.get("version")).toBe("draft");
    expect(url.searchParams.get("language")).toBe("pl");
  }
  expect(request.mock.calls.some(([input]) => new URL((input as Request).url).searchParams.has("by_uuids"))).toBe(true);
  expect(readCachedStory).not.toHaveBeenCalled();
  expect(readCachedSiteSettings).not.toHaveBeenCalled();
  expect(cacheLife).not.toHaveBeenCalled();
  expect(cacheTag).not.toHaveBeenCalled();
});

test("requires a preview access token and keeps draft reads disabled in production", async () => {
  // Given
  const request = vi.spyOn(globalThis, "fetch");
  const options = {
    spaceId: 123,
    accessToken: "test",
    region: "eu" as const,
    preview: false,
    siteSettingsComponent: "settings",
    readCachedStory: async () => null,
    readCachedSiteSettings: async () => null,
  };
  const runtime = createStoryblokRuntime(options);

  // When
  const createPreview = () => createStoryblokRuntime({ ...options, preview: true, accessToken: "" });
  const story = runtime.getDraftStory(42);
  const settings = runtime.getDraftSiteSettings("menu");

  // Then
  expect(createPreview).toThrow("preview access token");
  expect(runtime.validatePreviewRequest(new URLSearchParams())).toBeNull();
  await expect(story).rejects.toThrow("preview mode");
  await expect(settings).rejects.toThrow("preview mode");
  expect(request).not.toHaveBeenCalled();
});

test.each([false, true])("builds a paginated sitemap without resolving relations or propagates a page error (%s)", async (fail) => {
  // Given
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    full_slug: `page-${index + 1}`,
    content: { component: "settings" },
  }));
  const relUuid = "00000000-0000-0000-0000-000000000101";
  const secondPage = [
    { id: 101, full_slug: "żółć", content: { component: "page" } },
    { id: 102, full_slug: "hidden", content: { component: "page" } },
  ];
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ stories: firstPage, rel_uuids: [relUuid], cv: 1 }))
    .mockResolvedValueOnce(
      fail
        ? Response.json({}, { status: 401 })
        : Response.json({ stories: secondPage, rel_uuids: [relUuid], cv: 1 }),
    );
  const runtime = createStoryblokRuntime({
    spaceId: 123,
    accessToken: "test",
    region: "eu",
    preview: false,
    siteSettingsComponent: "settings",
    resolveRelations: ["page.related"],
    readCachedStory: async () => null,
    readCachedSiteSettings: async () => null,
  });
  const pathsForStory = vi.fn((story: { full_slug: string }) =>
    story.full_slug === "hidden"
      ? null
      : {
          en: `/en/${story.full_slug}?a=1&b=2`,
          pl: `/pl/${story.full_slug}?a=1&b=2`,
          "x-default": `/pl/${story.full_slug}?a=1&b=2`,
        },
  );

  // When
  const entries = runtime.readSitemapForCache({
    baseUrl: "https://example.com",
    resolveRelations: false,
    pathsForStory,
  });

  // Then
  const languages = {
    en: "https://example.com/en/%C5%BC%C3%B3%C5%82%C4%87?a=1&amp;b=2",
    pl: "https://example.com/pl/%C5%BC%C3%B3%C5%82%C4%87?a=1&amp;b=2",
    "x-default": "https://example.com/pl/%C5%BC%C3%B3%C5%82%C4%87?a=1&amp;b=2",
  };
  if (fail) {
    await expect(entries).rejects.toMatchObject({ response: { status: 401 } });
  } else {
    const sitemap = await entries;
    expect(sitemap).toEqual([languages.en, languages.pl].map((url) => ({ url, alternates: { languages } })));
    const xml = resolveSitemap(sitemap);
    expect(xml).toContain(`<loc>${languages.en}</loc>`);
    expect(xml).toContain(`hreflang="pl" href="${languages.pl}"`);
    expect(xml).toContain(`hreflang="x-default" href="${languages.pl}"`);
    expect(xml.split(`<loc>${languages.pl}</loc>`)).toHaveLength(2);
    expect(xml).not.toContain("&b=2");
  }
  expect(pathsForStory).toHaveBeenCalledTimes(fail ? 0 : 2);
  expect(cacheTag).toHaveBeenCalledExactlyOnceWith(runtime.spaceChangeTag);
  expect(fetch).toHaveBeenCalledTimes(2);
  const requests = fetch.mock.calls.map(([input]) => input as Request);
  const queries = requests.map((request) => new URL(request.url).searchParams);
  expect(queries.map((query) => query.get("page"))).toEqual(["1", "2"]);
  expect(queries.every((query) => !query.has("resolve_relations") && !query.has("by_uuids"))).toBe(true);
  expect(queries[0].get("cv")).toEqual(queries[1].get("cv"));
  expect(queries.every((query) => query.get("version") === "published")).toBe(true);
  expect(requests.every((request) => request.cache === "no-store")).toBe(true);
});

test.each([false, true])("validates Delivery API configuration in preview mode %s", (preview) => {
  // Given
  const options = {
    spaceId: "123",
    accessToken: "test",
    region: "eu" as const,
    preview,
    siteSettingsComponent: "settings",
    readCachedStory: async () => null,
    readCachedSiteSettings: async () => null,
  };

  // When
  const emptyToken = () => createStoryblokRuntime({ ...options, accessToken: "" });
  const blankToken = () => createStoryblokRuntime({ ...options, accessToken: "  " });
  const invalidSpace = () => createStoryblokRuntime({ ...options, spaceId: "01" });
  const emptySpace = () => createStoryblokRuntime({ ...options, spaceId: "" });

  // Then
  expect(emptyToken).toThrow("access token is required");
  expect(blankToken).toThrow("access token is required");
  expect(invalidSpace).toThrow("spaceId must be a positive safe integer");
  expect(emptySpace).toThrow("spaceId must be a positive safe integer");
});
