const WEBHOOK_BODY_LIMIT = 64 * 1024;

export class RequestBodyError extends Error {
  constructor(public readonly status: 400 | 413) {
    super("Invalid request body.");
  }
}

/** Enforce the limit while reading, including requests without Content-Length. */
export async function readBytes(request: Request): Promise<Uint8Array> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > WEBHOOK_BODY_LIMIT) {
    throw new RequestBodyError(413);
  }
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (!reader) return new Uint8Array();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > WEBHOOK_BODY_LIMIT) {
        await reader.cancel();
        throw new RequestBodyError(413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function parseWebhookBody(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RequestBodyError(400);
  }
}
