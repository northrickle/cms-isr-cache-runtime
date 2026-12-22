# Storyblok integration

The examples use the server-side `runtime` exported from `src/lib/storyblok.ts` in the [README](../README.md#quick-start). The import alias `@/` points to `src/`. The application supplies the content model, public routes and rendering. The runtime reads stories and tracks which cached results depend on them.

**Set up [webhook revalidation](#webhook-revalidation) before relying on published content.** Even a missing story can stay cached until an explicit invalidation. [Manual revalidation](#manual-revalidation) lets you recover after a missed event.

## Environment

Keep tokens and secrets on the server. Give the Edge function only the values marked for Edge. The examples read these variables from the application environment.

| Variable | Where | Value |
| --- | --- | --- |
| `STORYBLOK_SPACE_ID` | Server | Positive numeric ID of the space |
| `STORYBLOK_DELIVERY_API_TOKEN` | Server | Delivery API token for published content, or a preview token on the preview deployment |
| `STORYBLOK_IS_PREVIEW` | Server and Edge | `true` only on the preview deployment |
| `STORYBLOK_WEBHOOK_REVALIDATION_TOKEN` | Webhook route | Secret shared with the Storyblok webhook URL |
| `STORYBLOK_WEBHOOK_EDGE_SECRET` | Webhook route and Edge | Shared secret for signing and verifying forwarded requests |
| `STORYBLOK_WEBHOOK_ALLOWED_IPS` | Webhook route and Edge | Same comma-separated list of Storyblok webhook IPv4 addresses on both sides |
| `ADMIN_REVALIDATION_TOKEN` | Optional admin route | Bearer token for manual revalidation |
| `SITE_URL` | Sitemap | Public site origin, such as `https://example.com` |

Generate a separate value for each webhook, Edge and admin secret. Each must contain 32 random bytes encoded as 64 lowercase hexadecimal characters. Run this command once per secret and store each result in the deployment's secret manager.

```sh
openssl rand -hex 32
```

To share the server module between deployments, replace `preview: false` in the quick start with `preview: process.env.STORYBLOK_IS_PREVIEW === "true"`. Preview deployments require a preview token. Both revalidation routes return `403` in preview, so you can omit their secrets there.

## Published stories and site settings

Pass route segments to the page reader and a full slug to the settings reader. An empty segment list selects `home`. Avoid UUID-shaped slugs because the [Delivery API client](https://www.storyblok.com/docs/libraries/js/content-delivery-api-client#clientstoriesget) treats them as identifiers.

```ts
import { runtime } from "@/lib/storyblok";

const home = await runtime.getPublishedStory([]);
const article = await runtime.getPublishedStory(["articles", "first-post"], "pl");
const settings = await runtime.getPublishedSiteSettings("settings/blog", "pl");
```

Omit the language to use the space default. Each language has its own cache entry. A webhook for the shared path expires all language variants.

| Reader | Success | Missing story | Unexpected component |
| --- | --- | --- | --- |
| `getPublishedStory` | Full story including `content` | `null` | Returns `null` for the settings component |
| `getPublishedSiteSettings` | Only the story's `content` | `null` | Throws if the component differs from `siteSettingsComponent` |

Several settings stories can share one component. For example, `settings/blog` and `settings/store` can both use `site_settings`. Each has its own dependencies and cache entry.

### Links and relations

Resolved story links expose `link.story.full_slug`. Map that slug to a public URL using the application's routing rules. Add `resolveRelations: ["card.content_reference"]` to the runtime options to expand a relation on a `card` block. Substitute the component and field names from your space.

Deep or unresolved references can remain UUIDs. The runtime tracks these UUIDs for configured relations, so publishing the target can also invalidate the referring story. For entries that exceed the 128-tag limit, the runtime falls back to invalidating them on every supported story event.

### Types from a Storyblok schema

If the application uses the [Storyblok CLI](https://www.storyblok.com/docs/tooling/cli/schema/init), install `@storyblok/schema` and declare `@storyblok/api-client` directly in the application for the type imports below. To initialize a schema from an existing space, run this in the application with the space ID set in the shell.

```sh
storyblok schema init --space "$STORYBLOK_SPACE_ID" --out-dir src/schema
```

Adapt the block names to the generated [schema](https://www.storyblok.com/docs/libraries/js/schema). Use these types for the runtime's two type arguments and the return values of the cache wrappers.

```ts
// src/lib/storyblok-types.ts
import type { Story } from "@storyblok/api-client";
import type { BlockContent, Schema } from "@storyblok/schema";
import type { schema } from "../schema/schema";

type Model = Schema<typeof schema>;
type Blocks = Model["blocks"];
type PageBlocks = Extract<Blocks, { name: "page" | "article" }>;
type SettingsBlock = Extract<Blocks, { name: "site_settings" }>;

export type ContentStory = Story<PageBlocks, Model["fieldPlugins"], Blocks>;
export type SiteSettings = BlockContent<SettingsBlock, Blocks, Model["fieldPlugins"]>;
```

## Webhook revalidation

The request passes through an Edge function before reaching the server route. Edge checks the source IP from the hosting platform and signs the forwarded request. The server verifies the token, signature, source IP and space ID. A missing list or a single invalid IPv4 entry blocks all webhook traffic.

### Server route

```ts
// src/app/api/storyblok/revalidate/route.ts
import { runtime as cms } from "@/lib/storyblok";

export const POST = cms.createWebhookHandler({
  webhookToken: process.env.STORYBLOK_WEBHOOK_REVALIDATION_TOKEN!,
  edgeSecret: process.env.STORYBLOK_WEBHOOK_EDGE_SECRET!,
  allowedIps: process.env.STORYBLOK_WEBHOOK_ALLOWED_IPS!,
});
```

### Edge function on Netlify

Use the separate `cms-isr-cache-runtime/edge` export. On other platforms, provide the trusted client IP and a function that forwards the signed request unchanged.

```ts
// netlify/edge-functions/storyblok-webhook.ts
import type { Context } from "@netlify/edge-functions";
import { handleEdgeRequest } from "cms-isr-cache-runtime/edge";

export default function handler(request: Request, context: Context) {
  return handleEdgeRequest(
    request,
    {
      ip: context.ip,
      next: (forwarded) => forwarded ? context.next(forwarded) : context.next(),
    },
    {
      edgeSecret: Netlify.env.get("STORYBLOK_WEBHOOK_EDGE_SECRET") ?? "",
      allowedIps: Netlify.env.get("STORYBLOK_WEBHOOK_ALLOWED_IPS"),
      preview: Netlify.env.get("STORYBLOK_IS_PREVIEW") === "true",
      adminPath: "/api/cache/revalidate-all",
    },
  );
}
```

Bind the function to the webhook route in `netlify.toml`.

```toml
[[edge_functions]]
path = "/api/storyblok/revalidate"
function = "storyblok-webhook"
```

### Storyblok events

In Storyblok, set the webhook URL to `https://example.com/api/storyblok/revalidate?token=<webhook-token>`. Replace the origin and placeholder. Use exactly one `token` parameter and redact the URL in logs and screenshots.

Enable the following [story events](https://www.storyblok.com/docs/concepts/webhooks#story). All four require `space_id`, `full_slug` and `story_uuid`. A numeric `story_id` cannot replace the UUID.

| Action | Entries expired |
| --- | --- |
| `published` | Path, UUID dependencies and space-wide collections |
| `unpublished`, `deleted` | Same entries plus the branch under `full_slug` |
| `moved` | Same entries plus both paths and branches under `old_full_slug` and `full_slug` |

**Check the response body.** A handled event returns `200` with `{"result":"Revalidated"}`. An unsupported event can return `200` with `{"result":"Ignored"}`. The next server read of an expired entry waits for fresh content.

## Manual revalidation

Mount this optional route to expire all published stories, settings and collections tagged for the configured space. It can receive requests directly. If routed through the same Edge function, its path must match `adminPath` so the request reaches the server's bearer token check.

```ts
// src/app/api/cache/revalidate-all/route.ts
import { runtime as cms } from "@/lib/storyblok";

export const POST = cms.createAdminHandler({
  adminToken: process.env.ADMIN_REVALIDATION_TOKEN!,
});
```

Set `APP_URL` to the target deployment's origin before running the request.

```sh
curl -X POST "$APP_URL/api/cache/revalidate-all" \
  -H "Authorization: Bearer $ADMIN_REVALIDATION_TOKEN"
```

## Visual Editor preview

On the preview deployment, validate the [Visual Editor request](https://www.storyblok.com/docs/concepts/visual-editor#verify-the-preview-token) before reading any drafts. Keep draft reads outside cached functions.

```ts
import { runtime } from "@/lib/storyblok";

export async function readPreview(params: URLSearchParams) {
  const request = runtime.validatePreviewRequest(params);
  if (!request) return null;

  const { storyId, editorLanguage } = request;
  let language: string | undefined;
  if (editorLanguage?.kind === "code") {
    if (editorLanguage.code !== "pl") return null;
    language = editorLanguage.code;
  } else if (editorLanguage?.kind === "id") {
    if (editorLanguage.id !== "4567") return null;
    language = "pl";
  }

  return runtime.getDraftStory(storyId, language);
}
```

Replace the example language code and ID with your space's mapping. An omitted language or an explicit `default` uses the space default. The signature covers the space ID, token and timestamp. The story ID and language come from the request, so the application must enforce its own routing and access rules.

`getDraftStory` also accepts a full slug. For settings, use `runtime.getDraftSiteSettings("settings/blog", language)`. Draft readers follow the same component and missing-story rules as published readers.

## Sitemap

The runtime lists published stories, skips settings and tags the result with `runtime.spaceChangeTag`. Both webhook and manual revalidation expire that tag. Use it for other cached results that depend on the entire space.

```ts
// src/app/sitemap.ts
import { notFound } from "next/navigation";
import { runtime as cms } from "@/lib/storyblok";

export default async function sitemap() {
  "use cache";
  if (process.env.STORYBLOK_IS_PREVIEW === "true") notFound();

  return cms.readSitemapForCache({
    baseUrl: process.env.SITE_URL!,
    pathsForStory: ({ full_slug }) => full_slug === "home" ? "/" : `/${full_slug}`,
  });
}
```

Return a path starting with `/`, a language map such as `{ en: "/about", pl: "/pl/o-nas" }`, or `null` to omit a story. By default, the runtime resolves configured relations. Pass `resolveRelations: false` to this call if routing only needs basic story fields. The callback then receives the SDK's `Story` type and relations can remain UUIDs.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Content stays stale | Verify the webhook reached the route and returned `Revalidated`. Check the story UUID and configured relation names. |
| `400` | Check the event fields, especially the UUID and the previous slug on moves. |
| `401` | Verify the webhook URL token or the admin bearer token. |
| `403` | Check preview mode, the IP list, the shared Edge secret and the space ID. |
| `413` | The request body must fit within 64 KiB. |

For end-to-end checks, see [testing the archive](development.md#test-the-archive-in-an-app).
