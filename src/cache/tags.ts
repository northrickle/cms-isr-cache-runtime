import { createHash } from "node:crypto";
import { normalizeStorySlug } from "../stories/index.js";

// A practical lifetime of 100 years; only explicit invalidation refreshes content.
export const storyblokCacheLife = {
  revalidate: 3_153_600_000,
  expire: 3_153_600_001,
};
const MAX_CACHE_TAGS = 128;
const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

type DataObject = Record<string, unknown>;

function hashStorySlug(slug: string): string {
  return createHash("sha256").update(normalizeStorySlug(slug)).digest("hex");
}

function isObject(value: unknown): value is DataObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStory(value: DataObject): boolean {
  return (
    typeof value.uuid === "string" &&
    uuidPattern.test(value.uuid) &&
    typeof value.full_slug === "string" &&
    isObject(value.content) &&
    typeof value.content.component === "string"
  );
}

function isStoryMultilink(value: DataObject): boolean {
  return value.fieldtype === "multilink" && value.linktype === "story";
}

function isStoryRichTextLink(value: DataObject): value is DataObject & { attrs: DataObject } {
  return value.type === "link" && isObject(value.attrs) && value.attrs.linktype === "story";
}

export function createStoryblokTags(spaceId: string | number) {
  const prefix = `storyblok:${spaceId}`;
  return {
    all: `${prefix}:all`,
    overflow: `${prefix}:overflow`,
    spaceChange: `${prefix}:collection`,
    uuid: (uuid: string) => `${prefix}:uuid:${uuid.toLowerCase()}`,
    path: (slug: string) => `${prefix}:path:${hashStorySlug(slug)}`,
    branch: (slug: string) => `${prefix}:branch:${hashStorySlug(slug)}`,
  };
}

export function createTagsForCacheEntry(
  storyblokTags: ReturnType<typeof createStoryblokTags>,
  resolveRelations: readonly string[] = [],
): (slug: string, story?: unknown) => string[] {
  const relations = new Set(resolveRelations);

  function branchTags(slug: string): string[] {
    const segments = normalizeStorySlug(slug).split("/");
    return segments.map((_, index) => storyblokTags.branch(segments.slice(0, index + 1).join("/")));
  }

  /** Tags every story and link used by the rendered response, including unresolved references. */
  function tagsForCacheEntry(slug: string, story?: unknown): string[] {
    const tags = new Set([storyblokTags.all, storyblokTags.path(slug), ...branchTags(slug)]);
    const visited = new WeakSet<object>();

    function addReference(identifier: unknown): void {
      if (typeof identifier === "string" && uuidPattern.test(identifier)) {
        tags.add(storyblokTags.uuid(identifier));
      }
    }

    function addResolvedTarget(target: DataObject): void {
      addReference(target.uuid);
      const path = target.full_slug ?? target.slug;
      if (typeof path === "string") branchTags(path).forEach((tag) => tags.add(tag));
    }

    function addStoryLink(link: DataObject): void {
      addReference(link.id);
      addReference(link.uuid);
      // resolve_links returns routing data without a story's content.
      if (isObject(link.story)) addResolvedTarget(link.story);
    }

    function visitReference(value: unknown): void {
      if (Array.isArray(value)) value.forEach(visitReference);
      else if (isObject(value)) visit(value);
      else addReference(value); // Unresolved relation: only its UUID is available.
    }

    function visit(value: unknown): void {
      if (Array.isArray(value)) {
        if (visited.has(value)) return;
        visited.add(value);
        value.forEach(visit);
        return;
      }
      if (!isObject(value) || visited.has(value)) return;
      visited.add(value);

      if (isStory(value)) addResolvedTarget(value);
      if (isStoryMultilink(value)) addStoryLink(value);
      if (isStoryRichTextLink(value)) addStoryLink(value.attrs);

      for (const [field, child] of Object.entries(value)) {
        if (relations.has(`${value.component}.${field}`)) visitReference(child);
        else visit(child);
      }
    }

    visit(story);
    if (tags.size > MAX_CACHE_TAGS) {
      return [storyblokTags.all, storyblokTags.path(slug), storyblokTags.overflow];
    }
    return [...tags];
  }

  return tagsForCacheEntry;
}
