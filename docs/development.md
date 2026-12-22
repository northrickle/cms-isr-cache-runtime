# Development and releases

Use Node.js 24 or later and npm. Run the package checks from a clean checkout.
The tests use fixtures and require no Storyblok credentials.

## Check the package

```sh
npm ci
npm run typecheck
npm test
npm pack
```

`npm pack` runs the build through `prepack`. The build clears `dist/` first.
Check the file list printed by npm. The archive should include the manifest,
README, license, compiled JavaScript and type declarations for both entry
points. Keep tests, local configuration and credentials out of the archive.

## Test the archive in an app

Use a separate Next.js App Router app with `cacheComponents` enabled and a test
Storyblok space. Follow the [integration instructions](../README.md) with the
local archive. Run these commands in the app, adjusting the path and version.

```sh
npm install ../cms-isr-cache-runtime/cms-isr-cache-runtime-0.1.0.tgz
npx next build
npx next start
```

Check the first **server response** after each change. Keep the same server
and SDK client running across requests. Count Delivery API requests in the test
app to distinguish a cache hit from a fresh read that returns identical data.

### Published content and settings

- Read a page in the default language and a translation. Publish an edit, wait for the webhook to return `200` with `{"result":"Revalidated"}`, then request both versions again. Each should reflect the current published content.
- Cache settings that link to another story. Publishing the linked story should refresh the settings. Publishing an unrelated story should leave the settings cached.
- Request settings with the wrong `content.component` and expect an error. A missing story should return `null`.
- Warm the sitemap cache. Publish a story, then move it. After each webhook, verify that the first XML response lists the current URL and omits the old one.

### Links and relations

Feed raw Delivery API responses to `@storyblok/api-client`. Keep references
in the content and provide the targets in `links` and `rels`. Leave
`link.story` and inline relation objects for the client to populate.

- Verify that the app can read `link.story.full_slug` and the resolved story objects.
- Create two stories that refer to each other through `service_page.related_services`. Start from each slug. The direct relation should be a story object, deeper references beyond the inline limit should remain UUIDs, and both caching and `JSON.stringify` should succeed.
- Leave a dependency as a UUID only. Publishing that dependency should invalidate the referring entry.

### Revalidation and preview

Exercise the signed webhook and the admin route in the local Netlify emulator.

- Send a signed publish event without `story_uuid` and expect `400`. A valid move event should invalidate both the old and new branches.
- Warm the page, settings and sitemap caches. Trigger authenticated admin revalidation and verify that the next reads refresh all three.
- In preview mode, verify that draft reads return unpublished changes and both revalidation endpoints return `403`.

## Publish a GitHub release

Only version tags pushed to `northrickle/cms-isr-cache-runtime` trigger publication.
A push to `main` runs CI. Start on a clean, up-to-date `main` in the public repository.

For the first release, the manifest already contains `0.1.0`. After CI passes,
tag that commit once.

```sh
git tag -a v0.1.0 -m "cms-isr-cache-runtime v0.1.0"
git push origin v0.1.0
```

For subsequent releases, choose `patch`, `minor` or `major`. For example:

```sh
npm version patch
git push origin main --follow-tags
```

The version command updates the manifest and lockfile, commits them and creates
an annotated tag. The Release workflow checks the tag against the manifest,
runs type checking and tests, then builds and inspects the actual archive.
It publishes the archive with generated release notes and a versioned install
command using the built-in GitHub token. Keep `private: true` to prevent npm
registry publication.

Check **Actions → Release** and install the attached `.tgz` in a clean app
using the command in the [release notes](https://github.com/northrickle/cms-isr-cache-runtime/releases).
GitHub's automatic source archives lack the compiled entry points.
