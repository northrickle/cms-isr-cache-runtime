import { createHash, timingSafeEqual } from "node:crypto";

export type PreviewParams = URLSearchParams | Readonly<Record<string, string | readonly string[] | undefined>>;

/** The Visual Editor language selection. Map numeric IDs to Delivery API language codes in the app. */
export type EditorLanguage =
  | { kind: "default" }
  | { kind: "code"; code: string }
  | { kind: "id"; id: string };

function valuesFor(params: PreviewParams, key: string): readonly string[] {
  if (params instanceof URLSearchParams) return params.getAll(key);
  const value = params[key];
  return typeof value === "string" ? [value] : value ?? [];
}

export function verifyPreviewRequest(
  params: PreviewParams,
  spaceId: string,
  previewToken: string,
  now = Math.floor(Date.now() / 1000),
): { storyId: number; editorLanguage?: EditorLanguage } | null {
  const keys = ["_storyblok", "_storyblok_tk[space_id]", "_storyblok_tk[timestamp]", "_storyblok_tk[token]"];
  const values = keys.map((key) => valuesFor(params, key));
  if (values.some((items) => items.length !== 1)) return null;

  const [[rawStoryId], [requestSpaceId], [timestamp], [token]] = values;
  if (!/^[1-9]\d*$/.test(rawStoryId) || requestSpaceId !== spaceId) return null;
  if (!/^\d+$/.test(timestamp) || !/^[a-f0-9]{40}$/.test(token)) return null;

  const storyId = Number(rawStoryId);
  const timestampSeconds = Number(timestamp);
  const age = now - timestampSeconds;
  if (!Number.isSafeInteger(storyId) || !Number.isSafeInteger(timestampSeconds) || age < 0 || age >= 3600) return null;

  const expected = createHash("sha1").update(`${spaceId}:${previewToken}:${timestamp}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(token, "hex"))) return null;

  const editorLanguages = valuesFor(params, "_storyblok_lang");
  if (editorLanguages.length > 1) return null;

  const [language] = editorLanguages;
  if (language === undefined) return { storyId };
  if (language === "default") return { storyId, editorLanguage: { kind: "default" } };
  if (/^[1-9]\d*$/.test(language)) return { storyId, editorLanguage: { kind: "id", id: language } };
  if (/^[a-z]{2,3}(?:[-_][a-zA-Z0-9]{2,8})*$/.test(language)) {
    return { storyId, editorLanguage: { kind: "code", code: language } };
  }
  return null;
}
