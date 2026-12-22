import { expect, test } from "vitest";
import { validateAdminConfig, validateWebhookConfig } from "./config.js";

const scope = {
  spaceId: "123",
  preview: false,
};

test("validates credentials for each route independently", () => {
  // Given
  const token = "a".repeat(64);

  // When
  const invalidAdmin = () => validateAdminConfig(scope);
  const invalidWebhook = () => validateWebhookConfig({
    ...scope,
    webhookToken: token,
    edgeSecret: token,
  });

  // Then
  expect(invalidAdmin).toThrow("adminToken");
  expect(invalidWebhook).toThrow("Edge secret");
  expect(() => validateAdminConfig({
    ...scope,
    adminToken: token,
  })).not.toThrow();
  expect(() => validateWebhookConfig({
    ...scope,
    webhookToken: token,
    edgeSecret: "b".repeat(64),
  })).not.toThrow();
});

test("preview requires no invalidation credentials", () => {
  // Given
  const preview = {
    ...scope,
    preview: true,
  };

  // When
  const validate = () => {
    validateAdminConfig(preview);
    validateWebhookConfig(preview);
  };

  // Then
  expect(validate).not.toThrow();
});

test.each([undefined, "short", "A".repeat(64)])(
  "public handlers reject invalid credentials (%s)",
  (invalid) => {
    // Given
    const webhook = { ...scope, webhookToken: "a".repeat(64), edgeSecret: "b".repeat(64) };

    // When
    const invalidAdmin = () => validateAdminConfig({ ...scope, adminToken: invalid });
    const invalidWebhook = () => validateWebhookConfig({ ...webhook, webhookToken: invalid });
    const invalidEdge = () => validateWebhookConfig({ ...webhook, edgeSecret: invalid });

    // Then
    expect(invalidAdmin).toThrow("adminToken");
    expect(invalidWebhook).toThrow("webhookToken");
    expect(invalidEdge).toThrow("edgeSecret");
  },
);
