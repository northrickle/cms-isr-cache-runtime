import { afterEach, expect, test, vi } from "vitest";
import { createStoryLoader } from "./loader.js";

afterEach(() => vi.restoreAllMocks());

test("reads fresh published content through the SDK with the requested language", async () => {
  // Given
  const story = {
    id: 42,
    full_slug: "oferta/żółć",
    content: { component: "page" },
  };
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      story,
      cv: 1,
      rels: [],
      links: [],
    }),
  );
  const { fetchStory } = createStoryLoader("test", "eu", ["page.related"]);

  // When
  const result = await fetchStory("oferta/%C5%BC%C3%B3%C5%82%C4%87", "published", "pl");

  // Then
  expect(result).toEqual(story);
  const request = fetch.mock.calls[0][0] as Request;
  const url = new URL(request.url);
  expect(decodeURIComponent(url.pathname)).toBe("/v2/cdn/stories/oferta/żółć");
  expect(url.searchParams.get("version")).toBe("published");
  expect(url.searchParams.get("language")).toBe("pl");
  expect(url.searchParams.get("cv")).toMatch(/^\d+$/);
  expect(request.cache).toBe("no-store");
});

test.each([404, 401])("distinguishes upstream HTTP %s", async (status) => {
  // Given
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}, { status }));
  const { fetchStory } = createStoryLoader("test", "eu", []);

  // When
  const result = fetchStory("offers/item", "published");

  // Then
  if (status === 404) await expect(result).resolves.toBeNull();
  else await expect(result).rejects.toMatchObject({ response: { status } });
});

test("inlines raw links and reciprocal relations without introducing cycles", async () => {
  // Given
  const a = "00000000-0000-0000-0000-000000000001";
  const b = "00000000-0000-0000-0000-000000000002";
  const stories = [
    {
      id: 1,
      uuid: a,
      full_slug: "a",
      content: {
        _uid: "page",
        component: "page",
        related: [b],
      },
    },
    {
      id: 2,
      uuid: b,
      full_slug: "b",
      content: {
        _uid: "page",
        component: "page",
        related: [a],
      },
    },
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const slug = new URL((input as Request).url).pathname.split("/").at(-1);
    const story = stories.find((item) => item.full_slug === slug)!;
    return Response.json({
      cv: 1,
      story: {
        ...story,
        content: {
          ...story.content,
          link: {
            fieldtype: "multilink",
            linktype: "story",
            id: b,
          },
        },
      },
      rels: stories,
      links: [{
        id: 2,
        uuid: b,
        full_slug: "b",
      }],
    });
  });
  const { fetchStory } = createStoryLoader("test", "eu", ["page.related"]);

  // When
  const results = await Promise.all([fetchStory("a", "published"), fetchStory("b", "published")]);

  // Then
  expect(results[0]?.content).toMatchObject({
    link: { story: { full_slug: "b" } },
    related: [{
      uuid: b,
      content: { related: [{
        uuid: a,
        content: { related: [b] },
      }] },
    }],
  });
  expect(results[1]?.content).toMatchObject({ related: [{ uuid: a }] });
  expect(() => JSON.stringify(results)).not.toThrow();
});

test.each(["link_uuids", "rel_uuids"])("propagates a 404 while loading %s dependencies", async (field) => {
  // Given
  const uuid = "00000000-0000-0000-0000-000000000042";
  const primary = Response.json({
    story: {
      id: 1,
      uuid: "00000000-0000-0000-0000-000000000001",
      full_slug: "home",
      content: {
        component: "page",
        _uid: "home",
        related: uuid,
      },
    },
    cv: 1, links: [], rels: [], [field]: [uuid],
  });
  const missingDependency = Response.json({}, { status: 404 });
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(primary).mockResolvedValueOnce(missingDependency);
  const { fetchStory } = createStoryLoader("test", "eu", ["page.related"]);

  // When
  const result = fetchStory("home", "published");

  // Then
  await expect(result).rejects.toMatchObject({ response: { status: 404 } });
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("resolves links and configured relations for sitemap stories", async () => {
  // Given
  const uuid = "00000000-0000-0000-0000-000000000042";
  const related = { id: 42, uuid, full_slug: "related", content: { _uid: "related", component: "page" } };
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      stories: [
        {
          id: 1,
          full_slug: "home",
          content: {
            _uid: "home",
            component: "page",
            related: [uuid],
            link: { fieldtype: "multilink", linktype: "story", id: uuid },
          },
        },
      ],
      rels: [related],
      links: [related],
      cv: 1,
    }),
  );
  const { listPublishedStories } = createStoryLoader("test", "eu", ["page.related"]);

  // When
  const stories = [];
  for await (const story of listPublishedStories()) stories.push(story);

  // Then
  const query = new URL((fetch.mock.calls[0][0] as Request).url).searchParams;
  expect(query.get("resolve_links")).toBe("link");
  expect(query.get("resolve_relations")).toBe("page.related");
  expect(stories[0].content).toMatchObject({
    related: [{ full_slug: "related" }],
    link: { story: { full_slug: "related" } },
  });
});
