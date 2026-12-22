import type { MetadataRoute } from "next";
import type { Story } from "@storyblok/api-client";

type SitemapPaths = string | Readonly<Record<string, string>> | null;
type SitemapStory<ContentStory> = ContentStory & { full_slug: string; uuid: string };

export type SitemapOptions<ContentStory> = { baseUrl: string } & (
  | {
      resolveRelations?: true;
      pathsForStory: (story: SitemapStory<ContentStory>) => SitemapPaths;
    }
  | {
      resolveRelations: false;
      pathsForStory: (story: Story) => SitemapPaths;
    }
);

function absoluteUrl(path: string, base: URL): string {
  const url = new URL(path, base);
  if (!path.startsWith("/") || path.startsWith("//") || url.origin !== base.origin) {
    throw new Error("A sitemap path must be relative to the configured site origin.");
  }
  // Next.js interpolates sitemap URLs into XML. URL.href leaves ampersands intact.
  return url.href.replaceAll("&", "&amp;");
}

export async function buildSitemap<ContentStory>(
  stories: AsyncIterable<Story>,
  siteSettingsComponent: string,
  options: SitemapOptions<ContentStory>,
): Promise<MetadataRoute.Sitemap> {
  const base = new URL(options.baseUrl);
  const entries: MetadataRoute.Sitemap = [];
  for await (const story of stories) {
    if (story.content.component === siteSettingsComponent) continue;
    const paths = options.resolveRelations === false
      ? options.pathsForStory(story)
      : options.pathsForStory(story as unknown as SitemapStory<ContentStory>);
    if (paths === null) continue;
    if (typeof paths === "string") {
      entries.push({ url: absoluteUrl(paths, base) });
      continue;
    }
    const languages = Object.fromEntries(
      Object.entries(paths).map(([locale, path]) => [locale, absoluteUrl(path, base)]),
    );
    for (const url of new Set(Object.values(languages))) entries.push({ url, alternates: { languages } });
  }
  return entries;
}
