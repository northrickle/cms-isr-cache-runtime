import { expect, test } from "vitest";
import { parseWebhookAllowedIps } from "./ip.js";

test("parses and deduplicates configured addresses with whitespace", () => {
  // Given
  const configuredIps = " 192.0.2.10, 192.0.2.11 ,192.0.2.10 ";
  // When
  const result = parseWebhookAllowedIps(configuredIps);
  // Then
  expect(result).toEqual([
    "192.0.2.10",
    "192.0.2.11",
  ]);
});

test.each([
  undefined,
  "",
  " ",
  "*",
  "192.0.2.10,",
  ",192.0.2.10",
  "192.0.2.10,invalid",
  "256.1.2.3",
  "01.2.3.4",
  "1.2.3",
  "192.0.2.0/24",
  "::1",
])("disables access for invalid configuration %s", (value) => {
  // Given an invalid configuration from the test table
  // When
  const result = parseWebhookAllowedIps(value);
  // Then
  expect(result).toEqual([]);
});
