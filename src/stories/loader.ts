import { createApiClient, type Story } from "@storyblok/api-client";

export function createStoryLoader(
  accessToken: string,
  region: NonNullable<Parameters<typeof createApiClient>[0]["region"]>,
  resolveRelations: readonly string[],
) {
  const linkQuery = { resolve_links: "link" as const };
  const relationQuery = resolveRelations.length > 0
    ? { resolve_relations: resolveRelations.join(",") }
    : {};
  const resolveQuery = { ...linkQuery, ...relationQuery };
  const client = createApiClient({
    accessToken,
    region,
    inlineLinks: true,
    inlineRelations: true,
    circularRelations: false,
    fetch: (input, init) => globalThis.fetch(new Request(input, { ...init, cache: "no-store" })),
    cache: {
      cv: "manual",
      strategy: ({ loadNetwork }) => loadNetwork(),
    },
  });

  async function fetchStory(
    identifier: string | number,
    version: "published" | "draft",
    language?: string,
  ): Promise<Story | null> {
    const target = typeof identifier === "string" ? decodeURIComponent(identifier) : String(identifier);
    const { data, error, response } = await client.stories.get(target, {
      query: {
        version,
        ...(language !== undefined && { language }),
        cv: Date.now(),
        ...resolveQuery,
      },
    });

    if (response.status === 404) return null;
    if (error) throw error;
    if (!data?.story) throw new Error("Missing story in the Delivery API response.");
    return data.story;
  };

  async function* listPublishedStories(resolveStoryRelations = true): AsyncGenerator<Story> {
    const perPage = 100;
    const cv = Date.now();
    const query = resolveStoryRelations ? resolveQuery : linkQuery;
    for (let page = 1; ; page++) {
      const { data, error } = await client.stories.list({
        query: { version: "published", page, per_page: perPage, cv, ...query },
      });
      if (error) throw error;
      if (!Array.isArray(data?.stories)) throw new Error("Missing stories in the Delivery API response.");
      yield* data.stories;
      if (data.stories.length < perPage) return;
    }
  }

  return { fetchStory, listPublishedStories };
}
