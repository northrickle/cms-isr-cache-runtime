# cms-isr-cache-runtime

A server-side integration for dependency-aware Incremental Static Regeneration
(ISR) with Storyblok and the Next.js App Router.

A page can show content from several stories. When an editor publishes a shared
story, every page that uses it may need fresh content. This runtime tracks
those dependencies while reading published stories and invalidates affected
cache entries when a webhook arrives.

Your application owns routing, rendering, content models and preview access.

## How it works

```mermaid
flowchart LR
  Page[Page or layout] --> Cache{Cached?}
  Cache -->|Hit| Render[Render content]
  Cache -->|Miss| API[Storyblok Delivery API]
  API --> Tags[Cache story with dependency tags]
  Tags --> Render
  Event[Storyblok webhook] --> Edge[Edge adapter]
  Edge --> Handler[Revalidation endpoint]
  Handler -->|Invalidate matching entries| Cache
```

Published content stays cached for a long time, including missing stories.
**Configure revalidation before relying on live updates.** After a matching
webhook, the next request waits for fresh content.

## Requirements

- Node.js 24 or later and an ESM application
- Next.js `^16.4.6` with the App Router and Cache Components enabled
- A Storyblok space, its region and a public Delivery API token

## Installation

Each [GitHub release](https://github.com/northrickle/cms-isr-cache-runtime/releases) includes an install command for its compiled archive. For example, to pin version `0.1.0`:

```sh
npm install https://github.com/northrickle/cms-isr-cache-runtime/releases/download/v0.1.0/cms-isr-cache-runtime-0.1.0.tgz
```

## Quick start

This example uses a published story with the slug `home`, a `page` component
and a text field named `title`. Adapt the types to your space. The runtime
reserves the component name `site_settings` for settings in this example.

### 1. Configure the application

Set `cacheComponents: true` in your Next.js configuration. Add the following
server-side values to the application's `.env.local`.

```dotenv
STORYBLOK_SPACE_ID=12345
STORYBLOK_DELIVERY_API_TOKEN=replace-with-your-delivery-token
```

### 2. Create the server module

Both cache wrappers live in the application. Provide both even if the first
page only reads a story. Set the region to match your space.

```ts
// src/lib/storyblok.ts
import { createStoryblokRuntime } from "cms-isr-cache-runtime";

type PageStory = { content: { component: "page"; title: string } };
type Settings = { component: "site_settings"; site_name: string };

async function readCachedStory(slug: string, language?: string): Promise<PageStory | null> {
  "use cache";
  return runtime.readStoryForCache(slug, language);
}

async function readCachedSiteSettings(slug: string, language?: string): Promise<Settings | null> {
  "use cache";
  return runtime.readSiteSettingsForCache(slug, language);
}

export const runtime = createStoryblokRuntime<PageStory, Settings>({
  spaceId: process.env.STORYBLOK_SPACE_ID!,
  accessToken: process.env.STORYBLOK_DELIVERY_API_TOKEN!,
  region: "eu",
  preview: false,
  siteSettingsComponent: "site_settings",
  readCachedStory,
  readCachedSiteSettings,
});
```

### 3. Render the home page

```tsx
// src/app/page.tsx
import { notFound } from "next/navigation";
import { runtime } from "../lib/storyblok";

export default async function HomePage() {
  const story = await runtime.getPublishedStory([]);
  if (!story) notFound();

  return <h1>{story.content.title}</h1>;
}
```

Start the application and open `/`. You should see the published title.
An empty segment list maps to `home`. For a catch-all route, pass
`slug ?? []` from the route parameters. Missing stories and settings stories
return `null` on page reads.

## Cache invalidation

Connect Storyblok to a POST route through the Edge adapter. Enable publication,
unpublication, deletion and move events. The adapter checks the caller's IP
and signs the request. The route validates the event and expires affected entries.

Follow the [integration guide](docs/integration.md) to configure the adapter,
route and secrets. Publish a title change and check for `{"result":"Revalidated"}`
before requesting the page again. A response of `{"result":"Ignored"}` leaves
the cache unchanged.

## API overview

The server entry point exports `createStoryblokRuntime` and the types
`StoryblokRuntimeOptions` and `EditorLanguage`.

| Runtime member | Purpose |
| --- | --- |
| `getPublishedStory`, `getPublishedSiteSettings` | Read a cached story or settings content. |
| `readStoryForCache`, `readSiteSettingsForCache` | Load and tag entries inside the application's cache wrappers. |
| `validatePreviewRequest` | Check an editor request and return the story ID and language selection. |
| `getDraftStory`, `getDraftSiteSettings` | Read drafts in preview mode. |
| `readSitemapForCache`, `spaceChangeTag` | Build a sitemap or tag other space-wide results. |
| `createWebhookHandler`, `createAdminHandler` | Create routes for selective or space-wide invalidation. |

The separate `cms-isr-cache-runtime/edge` entry point exports
`handleEdgeRequest`, the type `EdgeWebhookConfig` and the low-level helpers
`signProof` and `verifyProof`.

## Documentation

The [integration guide](docs/integration.md) covers languages, settings,
relations, preview, sitemaps and revalidation.

## Development

Run `npm ci`, `npm run typecheck` and `npm test` from a fresh clone.
The [development guide](docs/development.md) covers local builds, integration
checks and releases.

## License

[MIT](LICENSE).

## Trademarks

Storyblok is a trademark of Storyblok GmbH.

This is an independent open-source project and is not affiliated with,
endorsed by, or sponsored by Storyblok GmbH.

All references to Storyblok are made solely for identification and
compatibility purposes.

Vercel, the Vercel design, Next.js and related marks, designs and logos are trademarks or registered trademarks of Vercel, Inc. or its affiliates in the US and other countries.
