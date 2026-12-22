type RuntimeScope = {
  spaceId: string | number;
  preview: boolean;
};

export type WebhookConfig = RuntimeScope & {
  webhookToken?: string;
  edgeSecret?: string;
  allowedIps?: string;
};

export type AdminConfig = RuntimeScope & {
  adminToken?: string;
};

export type RevalidateTag = (tag: string, profile: "max" | { expire: 0 }) => void;

export function validateWebhookConfig(config: WebhookConfig): void {
  if (config.preview) return;
  validateSecret(config.webhookToken, "webhookToken");
  validateSecret(config.edgeSecret, "edgeSecret");
  if (config.webhookToken === config.edgeSecret) {
    throw new Error("Edge secret must differ from the webhook token.");
  }
}

export function validateAdminConfig(config: AdminConfig): void {
  if (!config.preview) validateSecret(config.adminToken, "adminToken");
}

function validateSecret(value: string | undefined, name: string): void {
  if (!/^[a-f\d]{64}$/.test(value ?? "")) {
    throw new Error(`${name} must contain 32 random bytes encoded as 64 lowercase hex characters.`);
  }
}
