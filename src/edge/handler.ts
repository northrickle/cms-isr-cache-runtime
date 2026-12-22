import { signProof } from "./proof.js";
import { parseWebhookAllowedIps } from "../revalidation/webhook/ip.js";
import { readBytes } from "../revalidation/webhook/body.js";

function errorResponse(status: number, result: string): Response {
  return Response.json({ result }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/** Use the same IP allowlist and shared secret as the Next.js webhook handler. */
export type EdgeWebhookConfig = {
  preview: boolean;
  allowedIps?: string;
  edgeSecret: string;
  adminPath: string;
};

type EdgeContext = {
  ip: string;
  next(request?: Request): Promise<Response>;
};

/**
 * Signs webhooks from allowed IPs and forwards the admin route to Next.js for authentication.
 * Supply the client IP from the hosting platform's trusted edge context.
 */
export async function handleEdgeRequest(
  request: Request,
  context: EdgeContext,
  config: EdgeWebhookConfig,
): Promise<Response> {
  try {
    const pathname = new URL(request.url).pathname;
    // Administrative authentication remains in Next.js; no IP restriction here.
    const response = pathname === config.adminPath
      ? await context.next()
      : await handleStoryblokWebhook(request, context, config);

    if (response.ok) console.info("[Storyblok edge] success", { status: response.status });
    else console.error("[Storyblok edge] failed", { status: response.status });

    return response;
  } catch (error: unknown) {
    console.error("[Storyblok edge] failed", { status: 500 });
    throw error;
  }
}

async function handleStoryblokWebhook(request: Request, context: EdgeContext, config: EdgeWebhookConfig): Promise<Response> {
  if (config.preview) {
    return errorResponse(403, "Forbidden");
  }
  if (request.method !== "POST") {
    return errorResponse(405, "Method not allowed");
  }
  const allowedIps = parseWebhookAllowedIps(config.allowedIps);
  if (!allowedIps.includes(context.ip)) {
    return errorResponse(403, "Forbidden");
  }

  const secret = config.edgeSecret;
  if (!/^[a-f\d]{64}$/.test(secret)) {
    return errorResponse(500, "Operation failed");
  }

  let body: Uint8Array;
  try {
    body = await readBytes(request);
  } catch {
    return errorResponse(413, "Invalid request");
  }

  try {
    const signedRequest = await createSignedRequest(request, body, context.ip, secret);
    return await context.next(signedRequest);
  } catch {
    return errorResponse(500, "Operation failed");
  }
}

async function createSignedRequest(
  request: Request,
  body: Uint8Array,
  ip: string,
  secret: string,
): Promise<Request> {
  const headers = new Headers(request.headers);
  const proof = await signProof(request, body, ip, secret);

  // Replace client-supplied proof with the result of our IP check.
  for (const [name, value] of Object.entries(proof)) {
    headers.set(name, value);
  }

  return new Request(request, {
    headers,
    body: new Uint8Array(body),
  });
}
