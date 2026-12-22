import { expect, test } from "vitest";
import { createStoryblokTags, createTagsForCacheEntry } from "./tags.js";
import { fullSlug, normalizeStorySlug } from "../stories/slug.js";

const storyblokTags = createStoryblokTags("123");
const tagsForCacheEntry = createTagsForCacheEntry(storyblokTags, [
  "card.content_reference",
  "service_page.related_services",
]);
const uuid = "11111111-1111-1111-1111-111111111111";
const otherUuid = "22222222-2222-2222-2222-222222222222";

test("home, folder startpages and encoded Unicode use canonical cache keys", () => {
  // Given
  // When
  const result = normalizeStorySlug("/");
  // Then
  expect(result).toBe("home");
  expect(normalizeStorySlug("/oferta/")).toBe("oferta");
  expect(fullSlug(["xó", "ył"])).toBe("x%C3%B3/y%C5%82");
  expect(storyblokTags.path("xó")).toBe(storyblokTags.path("x%C3%B3/"));
  expect(storyblokTags.path("a".repeat(500)).length).toBeLessThan(256);
});

test.each(["../home", "a//b", "a/%2F/b", "a/%5c/b", "%", "a?b", "%2e%2e"])(
  "rejects ambiguous slug %s",
  (slug) => {
    // Given
    // When
    const result = () => normalizeStorySlug(slug);
    // Then
    expect(result).toThrow();
  },
);

test("negative entries have a path, branch and global tag without a shared root branch", () => {
  // Given
  // When
  const result = tagsForCacheEntry("a/b");
  // Then
  expect(result).toEqual([
    storyblokTags.all,
    storyblokTags.path("a/b"),
    storyblokTags.branch("a"),
    storyblokTags.branch("a/b"),
  ]);
  expect(result).not.toContain(storyblokTags.branch("home"));
  expect(tagsForCacheEntry("another/b")).not.toContain(storyblokTags.branch("a"));
});

test("collects resolved UUIDs, nested references and unresolved UUIDs in links and SEO", () => {
  // Given
  const story = {
    id: 1,
    uuid,
    full_slug: "home",
    content: {
      component: "page",
      body: [
        {
          component: "card",
          content_reference: otherUuid,
        },
        {
          component: "service_page",
          related_services: [
            {
              id: 2,
              uuid: otherUuid,
              full_slug: "services/item",
              content: {
                component: "service_page",
                related_services: [uuid],
              },
            },
          ],
        },
      ],
      seo: [
        {
          component: "seo",
          canonical: {
            fieldtype: "multilink",
            linktype: "story",
            id: otherUuid,
          },
        },
      ],
      rich: {
        type: "link",
        attrs: {
          linktype: "story",
          uuid: otherUuid,
          story: {
            uuid: otherUuid,
            full_slug: "offers/item",
          },
        },
      },
    },
  };
  // When
  const tags = tagsForCacheEntry("home", story);
  // Then
  expect(tags).toEqual(
    expect.arrayContaining([
      storyblokTags.uuid(uuid),
      storyblokTags.uuid(otherUuid),
      storyblokTags.branch("services"),
      storyblokTags.branch("offers"),
    ]),
  );
  expect(tags.length).toBe(new Set(tags).size);
  expect(tagsForCacheEntry("unrelated")).not.toContain(storyblokTags.uuid(otherUuid));
});

test("uses a fallback tag when the story exceeds the Next.js tag limit", () => {
  // Given
  const stories = Array.from({ length: 130 }, (_, id) => ({
    id,
    uuid: `00000000-0000-0000-0000-${String(id).padStart(12, "0")}`,
    full_slug: `page-${id}`,
    content: { component: "page" },
  }));

  // When
  const tags = tagsForCacheEntry("home", stories);

  // Then
  expect(tags).toEqual([storyblokTags.all, storyblokTags.path("home"), storyblokTags.overflow]);
});

test("ignores UUID-shaped metadata and identifiers outside declared references", () => {
  // Given
  // When
  const tags = tagsForCacheEntry("home", {
    component: "page",
    metadata: {
      id: 99,
      uuid: otherUuid,
      slug: "not-a-story",
    },
    arbitrary: otherUuid,
    title: "42",
  });
  // Then
  expect(tags).toEqual(tagsForCacheEntry("home"));
});

test("collects unresolved relations and links without resolved story data", () => {
  // Given
  // When
  const tags = tagsForCacheEntry("home", {
    component: "service_page",
    related_services: [uuid, 42],
    canonical: {
      fieldtype: "multilink",
      linktype: "story",
      id: otherUuid,
    },
    rich: {
      type: "link",
      attrs: {
        linktype: "story",
        uuid,
      },
    },
  });
  // Then
  expect(tags).toEqual(
    expect.arrayContaining([
      storyblokTags.uuid(uuid),
      storyblokTags.uuid(otherUuid),
    ]),
  );
  expect(tags).not.toContain("storyblok:123:id:42");
});
