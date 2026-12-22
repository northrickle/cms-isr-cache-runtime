/** Canonical Delivery API slug; each path segment is encoded exactly once. */
export function normalizeStorySlug(value: string): string {
  const slug = value.replace(/^\/+|\/+$/g, "") || "home";
  return fullSlug(slug.split("/").map(decodeURIComponent));
}

function normalizeSlugSegment(segment: string): string {
  const isDotSegment = segment === "." || segment === "..";
  const containsInvalidCharacters = /[\\/?#\u0000-\u0020\u007f]/.test(segment);

  if (!segment || isDotSegment || containsInvalidCharacters) {
    throw new Error("Invalid story slug.");
  }
  return encodeURIComponent(segment);
}

export function fullSlug(slug?: readonly string[]): string {
  return slug?.length ? slug.map(normalizeSlugSegment).join("/") : "home";
}
