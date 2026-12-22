import { createStoryblokTags } from "../cache/index.js";
import { validateAdminConfig, type AdminConfig, type RevalidateTag } from "./config.js";
import { respondToRevalidation } from "./response.js";
import { matchesSecret } from "./security.js";

export function createAdminHandler(
  config: AdminConfig,
  revalidateTag: RevalidateTag,
): (request: Request) => Promise<Response> {
  validateAdminConfig(config);
  const { preview, adminToken } = config;
  const storyblokTags = createStoryblokTags(config.spaceId);
  return async function POST(request: Request): Promise<Response> {
    if (preview) return respondToRevalidation("cache", 403, "Forbidden");
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
    if (!matchesSecret(token, adminToken ?? "")) return respondToRevalidation("cache", 401, "Unauthorized");
    try {
      revalidateTag(storyblokTags.all, { expire: 0 });
      revalidateTag(storyblokTags.spaceChange, { expire: 0 });
      return respondToRevalidation("cache", 200, "Revalidated");
    } catch {
      return respondToRevalidation("cache", 500, "Operation failed");
    }
  };
}
