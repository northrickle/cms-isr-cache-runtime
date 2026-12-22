import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { verifyPreviewRequest } from "./preview.js";

const now = 1_800_000_000;
const spaceId = "123";
const token = "test-preview-token";

function signedParams(timestamp = String(now)) {
  return new URLSearchParams({
    _storyblok: "456",
    _storyblok_lang: "4567",
    "_storyblok_tk[space_id]": spaceId,
    "_storyblok_tk[timestamp]": timestamp,
    "_storyblok_tk[token]": createHash("sha1").update(`${spaceId}:${token}:${timestamp}`).digest("hex"),
  });
}

test.each([0, 3599])("accepts a signed request aged %i seconds in both input formats", (age) => {
  // Given
  const params = signedParams(String(now - age));

  // When
  const query = verifyPreviewRequest(params, spaceId, token, now);
  const record = verifyPreviewRequest(Object.fromEntries(params), spaceId, token, now);

  // Then
  expect(query).toEqual({ storyId: 456, editorLanguage: { kind: "id", id: "4567" } });
  expect(record).toEqual(query);
});

test.each([
  { value: undefined, expected: { storyId: 456 } },
  { value: "default", expected: { storyId: 456, editorLanguage: { kind: "default" } } },
  { value: "en", expected: { storyId: 456, editorLanguage: { kind: "code", code: "en" } } },
  { value: "pl", expected: { storyId: 456, editorLanguage: { kind: "code", code: "pl" } } },
  { value: "es_co", expected: { storyId: 456, editorLanguage: { kind: "code", code: "es_co" } } },
])("preserves the editor language choice $value", ({ value, expected }) => {
  // Given
  const params = signedParams();
  if (value === undefined) params.delete("_storyblok_lang");
  else params.set("_storyblok_lang", value);

  // When
  const query = verifyPreviewRequest(params, spaceId, token, now);
  const record = verifyPreviewRequest(Object.fromEntries(params), spaceId, token, now);

  // Then
  expect(query).toStrictEqual(expected);
  expect(record).toStrictEqual(query);
});

test.each([
  ["4567", "default"],
  ["4567", "4567"],
  [""],
  ["invalid"],
  ["pl", "en"],
  ["0"],
  ["1.5"],
  ["-1"],
  [" 123"],
].map((values) => ({ values })))(
  "rejects invalid editor language values $values",
  ({ values }) => {
    // Given
    const params = signedParams();
    params.delete("_storyblok_lang");
    for (const value of values) params.append("_storyblok_lang", value);

    // When
    const query = verifyPreviewRequest(params, spaceId, token, now);
    const record = verifyPreviewRequest(
      { ...Object.fromEntries(params), _storyblok_lang: values },
      spaceId,
      token,
      now,
    );

    // Then
    expect(query).toBeNull();
    expect(record).toBeNull();
  },
);

test.each([3600, 3601, -1])("rejects a signed request aged %i seconds", (age) => {
  // Given
  const params = signedParams(String(now - age));

  // When
  const result = verifyPreviewRequest(params, spaceId, token, now);

  // Then
  expect(result).toBeNull();
});

test.each(["_storyblok", "_storyblok_tk[space_id]", "_storyblok_tk[timestamp]", "_storyblok_tk[token]"])(
  "rejects a missing or duplicated %s",
  (key) => {
    // Given
    const params = signedParams();
    const missing = new URLSearchParams(params);
    missing.delete(key);
    const duplicate = { ...Object.fromEntries(params), [key]: params.getAll(key).concat(params.get(key)!) };

    // When
    const missingResult = verifyPreviewRequest(missing, spaceId, token, now);
    const duplicateResult = verifyPreviewRequest(duplicate, spaceId, token, now);

    // Then
    expect(missingResult).toBeNull();
    expect(duplicateResult).toBeNull();
  },
);

test.each([
  ["_storyblok", "0"],
  ["_storyblok", "../another-story"],
  ["_storyblok", "9007199254740992"],
  ["_storyblok_tk[space_id]", "789"],
  ["_storyblok_tk[timestamp]", "1.8e9"],
  ["_storyblok_tk[token]", "0".repeat(40)],
  ["_storyblok_tk[token]", "g".repeat(40)],
])("rejects an invalid %s", (key, value) => {
  // Given
  const params = signedParams();
  params.set(key, value);

  // When
  const result = verifyPreviewRequest(params, spaceId, token, now);

  // Then
  expect(result).toBeNull();
});

test("rejects a signature generated with a different token", () => {
  // Given
  const params = signedParams();

  // When
  const result = verifyPreviewRequest(params, spaceId, "another-token", now);

  // Then
  expect(result).toBeNull();
});
