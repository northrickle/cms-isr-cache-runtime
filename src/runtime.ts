import "server-only";
import type { Story } from "@storyblok/api-client";
import type { MetadataRoute } from "next";
import { cacheLife, cacheTag, revalidateTag } from "next/cache.js";
import { verifyPreviewRequest, type PreviewParams } from "./preview.js";
import { buildSitemap, type SitemapOptions } from "./sitemap.js";
import { createStoryblokTags, createTagsForCacheEntry, storyblokCacheLife } from "./cache/index.js";
import {
  createAdminHandler,
  createWebhookHandler,
  type AdminConfig,
  type WebhookConfig,
} from "./revalidation/index.js";
import { createStoryLoader, fullSlug, normalizeStorySlug } from "./stories/index.js";

type Component = { component: string };
type StoryWithComponent = { content: Component };

/** Configuration for one Storyblok space and its application-defined cache functions. */
export type StoryblokRuntimeOptions<ContentStory extends StoryWithComponent, SiteSettings extends Component> = {
  spaceId: string | number;
  /** Use a preview token when preview is enabled. Keep this value on the server. */
  accessToken: string;
  region: Parameters<typeof createStoryLoader>[1];
  preview: boolean;
  siteSettingsComponent: SiteSettings["component"];
  resolveRelations?: readonly string[];
  /** Wrap `runtime.readStoryForCache` in a Next.js function with `"use cache"`. */
  readCachedStory: (slug: string, language?: string) => Promise<ContentStory | null>;
  /** Wrap `runtime.readSiteSettingsForCache` in a Next.js function with `"use cache"`. */
  readCachedSiteSettings: (slug: string, language?: string) => Promise<SiteSettings | null>;
};

function validateSpaceId(spaceId: string | number): void {
  const id = Number(spaceId);
  if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== String(spaceId)) {
    throw new Error("spaceId must be a positive safe integer.");
  }
}

function validateAccessToken(accessToken: string, preview: boolean): void {
  if (!accessToken?.trim()) {
    throw new Error(
      preview ? "A preview access token is required." : "A Delivery API access token is required.",
    );
  }
}

/** Creates server-side helpers for published content, draft previews, sitemaps and revalidation. */
export function createStoryblokRuntime<ContentStory extends StoryWithComponent, SiteSettings extends Component>(
  options: StoryblokRuntimeOptions<ContentStory, SiteSettings>,
) {
  const {
    spaceId,
    accessToken,
    region,
    preview,
    siteSettingsComponent,
    resolveRelations = [],
    readCachedStory,
    readCachedSiteSettings,
  } = options;

  validateSpaceId(spaceId);
  validateAccessToken(accessToken, preview);

  const storyblokTags = createStoryblokTags(spaceId);
  const tagsForCacheEntry = createTagsForCacheEntry(storyblokTags, resolveRelations);
  const { fetchStory, listPublishedStories } = createStoryLoader(accessToken, region, resolveRelations);
  const revalidationScope = {
    spaceId,
    preview,
  };

  function getPublishedStory(segments: readonly string[], language?: string): Promise<ContentStory | null> {
    return readCachedStory(fullSlug(segments), language);
  }

  function getPublishedSiteSettings(slug: string, language?: string): Promise<SiteSettings | null> {
    return readCachedSiteSettings(normalizeStorySlug(slug), language);
  }

  async function readAndTagStory(
    slug: string,
    language?: string,
  ): ReturnType<typeof fetchStory> {
    const story = await fetchStory(slug, "published", language);
    cacheLife(storyblokCacheLife);
    cacheTag(...tagsForCacheEntry(slug, story));
    return story;
  }

  function selectStory(story: Story | null): ContentStory | null {
    if (!story || story.content.component === siteSettingsComponent) return null;
    return story as unknown as ContentStory;
  }

  function selectSettings(story: Story | null, slug: string): SiteSettings | null {
    if (!story) return null;
    if (story.content.component !== siteSettingsComponent) {
      throw new Error(`The story "${slug}" must use the "${siteSettingsComponent}" content type.`);
    }
    return story.content as unknown as SiteSettings;
  }

  async function readStoryForCache(slug: string, language?: string): Promise<ContentStory | null> {
    return selectStory(await readAndTagStory(slug, language));
  }

  async function readSiteSettingsForCache(slug: string, language?: string): Promise<SiteSettings | null> {
    return selectSettings(await readAndTagStory(slug, language), slug);
  }

  function validatePreviewRequest(params: PreviewParams) {
    return preview ? verifyPreviewRequest(params, String(spaceId), accessToken) : null;
  }

  function requirePreview(): void {
    if (!preview) throw new Error("Draft reads require preview mode.");
  }

  async function getDraftStory(identifier: string | number, language?: string): Promise<ContentStory | null> {
    requirePreview();
    if (typeof identifier === "number" && (!Number.isSafeInteger(identifier) || identifier <= 0)) {
      throw new Error("Story ID must be a positive safe integer.");
    }
    const target = typeof identifier === "string" ? normalizeStorySlug(identifier) : identifier;
    return selectStory(await fetchStory(target, "draft", language));
  }

  async function getDraftSiteSettings(slug: string, language?: string): Promise<SiteSettings | null> {
    requirePreview();
    const normalized = normalizeStorySlug(slug);
    return selectSettings(await fetchStory(normalized, "draft", language), normalized);
  }

  async function readSitemapForCache(
    options: SitemapOptions<ContentStory>,
  ): Promise<MetadataRoute.Sitemap> {
    cacheLife(storyblokCacheLife);
    cacheTag(storyblokTags.spaceChange);
    return buildSitemap(listPublishedStories(options.resolveRelations), siteSettingsComponent, options);
  }

  function webhookHandler(config: Omit<WebhookConfig, "spaceId" | "preview">) {
    return createWebhookHandler({
      ...config,
      ...revalidationScope,
    }, revalidateTag);
  }

  function adminHandler(config: Omit<AdminConfig, "spaceId" | "preview">) {
    return createAdminHandler({
      ...config,
      ...revalidationScope,
    }, revalidateTag);
  }

  return {
    getPublishedStory,
    getDraftStory,
    getDraftSiteSettings,
    validatePreviewRequest,
    readSitemapForCache,
    getPublishedSiteSettings,
    readStoryForCache,
    readSiteSettingsForCache,
    createWebhookHandler: webhookHandler,
    createAdminHandler: adminHandler,
    spaceChangeTag: storyblokTags.spaceChange,
  };
}
