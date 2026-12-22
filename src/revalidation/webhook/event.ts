import type { createStoryblokTags } from "../../cache/index.js";
import { normalizeStorySlug } from "../../stories/index.js";
import { RequestBodyError } from "./body.js";

export type StoryblokAction = "published" | "unpublished" | "deleted" | "moved";
export type StoryblokEvent = {
  action: StoryblokAction;
  spaceId: number;
  slug: string;
  oldSlug?: string;
  storyUuid: string;
};

export function parseWebhookEvent(
  value: unknown,
): StoryblokEvent | { ignored: true; spaceId: number } {
  if (!value || typeof value !== "object") throw new RequestBodyError(400);
  const body = value as Record<string, unknown>;
  const { action, space_id: spaceId } = body;
  if (typeof action !== "string" || !positiveId(spaceId)) {
    throw new RequestBodyError(400);
  }

  switch (action) {
    case "published":
    case "unpublished":
    case "deleted":
    case "moved":
      break;
    default:
      return { ignored: true, spaceId };
  }

  const uuid = parseStoryUuid(body.story_uuid);
  return {
    action,
    spaceId,
    slug: parseWebhookSlug(body.full_slug),
    storyUuid: uuid,
    ...(action === "moved" && { oldSlug: parseWebhookSlug(body.old_full_slug) }),
  };
}

function parseStoryUuid(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)) {
    throw new RequestBodyError(400);
  }
  return value;
}

function parseWebhookSlug(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 4096) throw new RequestBodyError(400);
  try {
    return normalizeStorySlug(value);
  } catch {
    throw new RequestBodyError(400);
  }
}

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** A structural event expires its branch, never its ancestors or the entire site. */
export function tagsForRevalidation(event: StoryblokEvent, storyblokTags: ReturnType<typeof createStoryblokTags>): string[] {
  const tags = new Set([
    storyblokTags.uuid(event.storyUuid),
    storyblokTags.path(event.slug),
    storyblokTags.spaceChange,
    storyblokTags.overflow,
  ]);
  if (event.action !== "published") tags.add(storyblokTags.branch(event.slug));
  if (event.oldSlug) {
    tags.add(storyblokTags.path(event.oldSlug));
    tags.add(storyblokTags.branch(event.oldSlug));
  }
  return [...tags];
}
