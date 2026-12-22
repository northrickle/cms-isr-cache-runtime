import type { Story } from "@storyblok/api-client";
import { expectTypeOf, test } from "vitest";
import type { SitemapOptions } from "./sitemap.js";

test("requires a raw story callback when relations are disabled", () => {
  // Given
  type ContentStory = {
    content: { component: "page"; related: { full_slug: string } };
  };

  // When
  type Options = SitemapOptions<ContentStory>;
  type RawCallback = Extract<Options, { resolveRelations: false }>["pathsForStory"];

  // Then
  expectTypeOf<RawCallback>().parameter(0).toEqualTypeOf<Story>();
  expectTypeOf<{
    baseUrl: string;
    resolveRelations: false;
    pathsForStory: (story: ContentStory) => string;
  }>().not.toExtend<Options>();
});
