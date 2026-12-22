import { createStoryblokTags } from "../../cache/index.js";
import { verifyProof } from "../../edge/index.js";
import { validateWebhookConfig, type WebhookConfig, type RevalidateTag } from "../config.js";
import { respondToRevalidation } from "../response.js";
import { matchesSecret } from "../security.js";
import { parseWebhookBody, readBytes, RequestBodyError } from "./body.js";
import { parseWebhookEvent, tagsForRevalidation } from "./event.js";
import { parseWebhookAllowedIps } from "./ip.js";

export function createWebhookHandler(
  config: WebhookConfig,
  revalidateTag: RevalidateTag,
): (request: Request) => Promise<Response> {
  validateWebhookConfig(config);
  const { preview, webhookToken, edgeSecret } = config;
  const storyblokTags = createStoryblokTags(config.spaceId);
  const spaceId = String(config.spaceId);
  const allowedIps = parseWebhookAllowedIps(config.allowedIps);
  return async function POST(request: Request): Promise<Response> {
    if (preview) return respondToRevalidation("webhook", 403, "Forbidden");
    if (!hasValidWebhookToken(request, webhookToken ?? "")) {
      return respondToRevalidation("webhook", 401, "Unauthorized");
    }

    try {
      const bytes = await readBytes(request);
      if (!(await verifyProof(request, bytes, edgeSecret ?? "", allowedIps))) {
        return respondToRevalidation("webhook", 403, "Forbidden");
      }
      const event = parseWebhookEvent(parseWebhookBody(bytes));
      if (String(event.spaceId) !== spaceId) {
        return respondToRevalidation("webhook", 403, "Forbidden");
      }
      if ("ignored" in event) return respondToRevalidation("webhook", 200, "Ignored");

      for (const tag of tagsForRevalidation(event, storyblokTags)) revalidateTag(tag, { expire: 0 });
      return respondToRevalidation("webhook", 200, "Revalidated");
    } catch (error: unknown) {
      if (error instanceof RequestBodyError) {
        return respondToRevalidation("webhook", error.status, "Invalid request");
      }
      return respondToRevalidation("webhook", 500, "Operation failed");
    }
  };
}

function hasValidWebhookToken(request: Request, expectedToken: string): boolean {
  const tokens = new URL(request.url).searchParams.getAll("token");
  return tokens.length === 1 && matchesSecret(tokens[0], expectedToken);
}
